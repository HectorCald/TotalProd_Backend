const { supabase } = require('../../../config/supabase');
const { obtenerFechaBolivia, extraerFechaBase } = require('../../../utils/fechaRangeHelper');
const clients = require('../../clientes/clients');
const proveedores = require('../../proveedores/proveedores');
const Personal = require('../../personal/Personal');
const productsAlmacen = require('../../productos/almacen/productsAlmacen');
const productsAcopio = require('../../productos/acopio/productsAcopio');
const movimientosAlmacen = require('../../movimientos/almacen/movimientosAlmacen');
const movimientosAcopio = require('../../movimientos/acopio/movimientosAcopio');
const pedidosAlmacen = require('../../pedidos/almacen/pedidosAlmacen');
const pedidosAcopio = require('../../pedidos/acopio/pedidosAcopio');
const conteos = require('../../conteos/conteos');
const cotizaciones = require('../../cotizaciones/cotizaciones');
const gastos = require('../../pagos/gastos');
const deudas = require('../../deudas/deudas');
const sucursales = require('../../sucursales/sucursales');
const registrosProduccionDamabrava = require('../../custom/damabrava/produccion/registrosProduccionDamabrava');
const reglasProduccionDamabrava = require('../../custom/damabrava/reglas/reglasProduccionDamabrava');
const pagosDamabrava = require('../../custom/damabrava/pagos/pagosDamabrava');

const LIMITE_POR_PAGINA = 30;
const MAX_PAGINAS = 20;
const LIMITE_DETALLE = 5;
const LIMITE_FILAS_IA = 40;
const DIAS_VENTANA_DEFECTO = 30;

const STOPWORDS_BUSQUEDA = new Set([
  'de', 'del', 'la', 'el', 'los', 'las', 'en', 'con', 'sin', 'por', 'para',
  'distintas', 'distintos', 'diferentes', 'presentacion', 'presentaciones',
  'stock', 'precio', 'precios', 'producto', 'productos', 'cliente', 'clientes',
  'proveedor', 'proveedores', 'empleado', 'empleados', 'todo', 'todos', 'todas'
]);

const normalizarTexto = (valor = '') => {
  return String(valor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
};

const aComodinVocalesSQL = (texto = '') => {
  return normalizarTexto(texto)
    .replace(/[aeiou]/g, '_')
    .replace(/[\s\-*]+/g, '%');
};

const singularizarPalabra = (palabra = '') => {
  const p = normalizarTexto(palabra);
  if (p.length > 4 && p.endsWith('es')) return p.slice(0, -2);
  if (p.length > 3 && p.endsWith('s')) return p.slice(0, -1);
  return p;
};

const extraerTokensRelevantes = (texto = '') => {
  return normalizarTexto(texto)
    .split(/\s+/)
    .map((t) => t.replace(/[^a-z0-9]/g, ''))
    .filter((t) => t.length >= 2 && !STOPWORDS_BUSQUEDA.has(t));
};

const distanciaLevenshtein = (a = '', b = '') => {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const costo = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + costo);
    }
  }
  return dp[m][n];
};

const evaluarSimilitud = (candidatoTexto, consulta) => {
  const candNorm = normalizarTexto(candidatoTexto);
  const consNorm = normalizarTexto(consulta);
  if (!candNorm || !consNorm) return { tipo: 'ninguna', score: 0 };

  if (candNorm === consNorm) return { tipo: 'exacta', score: 100 };
  if (candNorm.includes(consNorm) || consNorm.includes(candNorm)) return { tipo: 'exacta', score: 92 };

  const tokensCons = extraerTokensRelevantes(consNorm);
  const tokensCand = candNorm.split(/\s+/).filter(Boolean);
  if (tokensCons.length === 0) return { tipo: 'ninguna', score: 0 };

  let tokensCoincidentes = 0;
  for (const tc of tokensCons) {
    const tcSing = singularizarPalabra(tc);
    const matchDirecto = tokensCand.some((cand) => {
      const candSing = singularizarPalabra(cand);
      if (cand.includes(tc) || candSing.includes(tcSing) || tcSing.includes(candSing)) return true;
      const dist = distanciaLevenshtein(candSing, tcSing);
      return tcSing.length >= 4 && dist <= 1;
    });
    if (matchDirecto) tokensCoincidentes += 1;
  }

  if (tokensCoincidentes === tokensCons.length) {
    return { tipo: 'exacta', score: 85 };
  }

  const distTotal = distanciaLevenshtein(candNorm, consNorm);
  if (consNorm.length >= 5 && distTotal <= 2) {
    return { tipo: 'exacta', score: 80 - distTotal };
  }

  if (tokensCoincidentes > 0) {
    return { tipo: 'sugerencia', score: 40 + tokensCoincidentes * 15 };
  }

  return { tipo: 'ninguna', score: 0 };
};

const filtrarConSugerencias = (lista, consulta, obtenerTextoPrincipal, obtenerCamposExtra = () => []) => {
  if (!consulta || !String(consulta).trim()) {
    return { exactos: lista, sugerencias: [] };
  }

  const evaluados = lista.map((item) => {
    const principal = obtenerTextoPrincipal(item);
    const simPrincipal = evaluarSimilitud(principal, consulta);
    let mejor = simPrincipal;

    if (simPrincipal.tipo !== 'exacta') {
      const extras = obtenerCamposExtra(item);
      for (const ex of extras) {
        const simEx = evaluarSimilitud(ex, consulta);
        if (simEx.score > mejor.score) mejor = simEx;
      }
    }
    return { item, ...mejor };
  });

  const exactos = evaluados
    .filter((e) => e.tipo === 'exacta')
    .sort((a, b) => b.score - a.score)
    .map((e) => e.item);

  const sugerencias = exactos.length === 0
    ? evaluados
        .filter((e) => e.tipo === 'sugerencia')
        .sort((a, b) => b.score - a.score)
        .slice(0, 8)
        .map((e) => obtenerTextoPrincipal(e.item))
        .filter(Boolean)
    : [];

  return { exactos, sugerencias };
};

const construirOrTokensSQL = (tokens, campo = 'name') => {
  const filtros = [];
  for (const token of tokens) {
    const base = singularizarPalabra(token);
    if (base.length < 2) continue;
    filtros.push(`${campo}.ilike.%${aComodinVocalesSQL(base)}%`);
    if (base !== token) {
      filtros.push(`${campo}.ilike.%${aComodinVocalesSQL(token)}%`);
    }
  }
  return Array.from(new Set(filtros));
};

const buscarEntidadConSugerenciasSQL = async ({ tabla, branchCol, branchId, nombre, onProgress, etiqueta }) => {
  if (!nombre || !branchId) return { idsExactos: null, sugerencias: [] };
  onProgress?.(`Buscando ${etiqueta} "${nombre}"...`);

  const tokens = extraerTokensRelevantes(nombre);
  const orConds = construirOrTokensSQL(tokens.length > 0 ? tokens : [nombre], 'name');

  let query = supabase
    .from(tabla)
    .select('id, name')
    .eq(branchCol, branchId);

  if (orConds.length > 0) {
    query = query.or(orConds.join(','));
  } else {
    query = query.ilike('name', `%${aComodinVocalesSQL(nombre)}%`);
  }

  const { data, error } = await query.limit(30);
  if (error) throw new Error(`Error al buscar ${etiqueta}`);

  const candidatos = data || [];
  const { exactos, sugerencias } = filtrarConSugerencias(candidatos, nombre, (c) => c.name);
  return {
    idsExactos: exactos.map((c) => c.id),
    sugerencias
  };
};

const limpiarTerminoBusquedaProducto = (search) => {
  if (!search || typeof search !== 'string') return null;
  const tokens = extraerTokensRelevantes(search);
  if (tokens.length === 0) return search.trim();
  return singularizarPalabra(tokens[0]);
};

const esCodigoDocumento = (search = '') => {
  const v = String(search || '').trim();
  return /^[A-Za-z]{1,8}-[A-Za-z0-9-]+$/.test(v);
};

const prepararSearchAlmacen = (search) => {
  if (!search || typeof search !== 'string') return null;
  const limpio = search.trim();
  if (!limpio) return null;
  if (esCodigoDocumento(limpio) || /^\d+$/.test(limpio)) {
    return limpio;
  }
  const tokens = extraerTokensRelevantes(limpio);
  if (tokens.length === 0) return limpio;
  return tokens.map(singularizarPalabra).join(' ');
};

const resolverRangoFechaConSearch = (fecha, search) => {
  if ((!fecha || typeof fecha !== 'object') && esCodigoDocumento(search)) {
    return {
      filtroFecha: { inicio: null, fin: null },
      rangoInfo: { inicio: null, fin: null, por_defecto_30_dias: false }
    };
  }
  return resolverRangoFecha(fecha);
};

const resolverEmpresaId = async (empresaId, branchId) => {
  if (empresaId) return empresaId;
  if (!branchId) return null;
  try {
    const sucursal = await sucursales.getById(branchId);
    return sucursal?.empresas?.id || sucursal?.empresa_id || null;
  } catch {
    return null;
  }
};

const requerirBranchId = (branchId) => {
  if (!branchId) {
    throw new Error('Se requiere una sucursal seleccionada para ejecutar esta consulta.');
  }
};

const requerirEmpresaId = async (empresaId, branchId) => {
  const resuelta = await resolverEmpresaId(empresaId, branchId);
  if (!resuelta) {
    throw new Error('Se requiere el ID de la empresa para ejecutar esta consulta.');
  }
  return resuelta;
};

const resolverRangoFecha = (fecha) => {
  if (fecha && typeof fecha === 'object') {
    const inicioRaw = fecha.inicio || fecha.fecha_inicio || fecha.fechaStrInicio;
    const finRaw = fecha.fin || fecha.fecha_fin || fecha.fechaStrFin;
    const inicio = inicioRaw ? extraerFechaBase(String(inicioRaw).trim()) : null;
    const fin = finRaw ? extraerFechaBase(String(finRaw).trim()) : null;
    if (inicio || fin) {
      return {
        filtroFecha: { inicio, fin },
        rangoInfo: { inicio, fin, por_defecto_30_dias: false }
      };
    }
  }

  const ahora = new Date();
  const hace30Dias = new Date(ahora.getTime() - DIAS_VENTANA_DEFECTO * 24 * 60 * 60 * 1000);
  const fin = obtenerFechaBolivia(ahora);
  const inicio = obtenerFechaBolivia(hace30Dias);

  return {
    filtroFecha: { inicio, fin },
    rangoInfo: { inicio, fin, por_defecto_30_dias: true }
  };
};

const paginarDe30En30 = async (obtenerPagina, onProgress, etiqueta) => {
  const acumulado = [];
  let totalEstimado = null;

  for (let page = 1; page <= MAX_PAGINAS; page++) {
    if (onProgress) {
      onProgress(
        page === 1
          ? `Consultando ${etiqueta}...`
          : `Recorriendo página ${page} de ${etiqueta} (${acumulado.length} registros)...`
      );
    }

    const res = await obtenerPagina(page, LIMITE_POR_PAGINA);
    if (res?.success === false) {
      throw new Error(res.message || `Error al consultar ${etiqueta}`);
    }

    const items = Array.isArray(res?.data) ? res.data : [];
    const totalPag = res?.pagination?.total ?? res?.pagination?.totalItems;
    if (totalEstimado === null && totalPag !== undefined) {
      totalEstimado = totalPag;
    }

    acumulado.push(...items);

    const hasNext = Boolean(res?.pagination?.hasNextPage);
    if (!hasNext || items.length < LIMITE_POR_PAGINA) {
      break;
    }
  }

  return {
    items: acumulado,
    totalReal: totalEstimado !== null ? Math.max(totalEstimado, acumulado.length) : acumulado.length
  };
};

const buscarCategoriaIdPorNombre = async (tabla, empresaId, nombre, onProgress) => {
  if (!nombre || !empresaId) return null;
  onProgress?.(`Buscando categoría "${nombre}"...`);
  const { data, error } = await supabase
    .from(tabla)
    .select('id, name')
    .eq('empresa_id', empresaId)
    .ilike('name', `%${aComodinVocalesSQL(nombre)}%`)
    .limit(1);
  if (error) return null;
  return data?.[0]?.id || null;
};

const enriquecerConDetalles = async (items, limite, obtenerDetalle, onProgress, etiquetaProgreso) => {
  const objetivo = items.slice(0, limite);
  if (objetivo.length === 0) return items;
  onProgress?.(`${etiquetaProgreso} (${objetivo.length} registros)...`);

  const detallesPorIndice = await Promise.all(
    objetivo.map((item) => obtenerDetalle(item).catch(() => null))
  );

  return items.map((item, idx) => (
    idx < objetivo.length && detallesPorIndice[idx]
      ? { ...item, ...detallesPorIndice[idx] }
      : item
  ));
};

const resumirPorEstado = (lista, campoMonto = null) => {
  const resumen = {};
  for (const item of lista) {
    const clave = item.estado || 'sin_estado';
    if (!resumen[clave]) {
      resumen[clave] = { cantidad: 0, ...(campoMonto ? { total: 0 } : {}) };
    }
    resumen[clave].cantidad += 1;
    if (campoMonto) {
      resumen[clave].total = Math.round((resumen[clave].total + (Number(item[campoMonto]) || 0)) * 100) / 100;
    }
  }
  return resumen;
};

const obtenerNombreResponsable = (item) => {
  if (item?.personal) {
    return item.personal.name || `${item.personal.first_name || ''} ${item.personal.last_name || ''}`.trim() || null;
  }
  if (item?.user) {
    return item.user.name || `${item.user.first_name || ''} ${item.user.last_name || ''}`.trim() || null;
  }
  return null;
};

const adjuntarMetaAccion = (resultado, tipoEntidad, itemsRaw = []) => {
  if (!resultado || typeof resultado !== 'object' || !Array.isArray(itemsRaw) || itemsRaw.length === 0) {
    return resultado;
  }
  // Propiedad no enumerable: invisible para JSON.stringify (no altera el prompt de la IA ni expone IDs)
  Object.defineProperty(resultado, '_rawMeta', {
    value: { tipoEntidad, items: itemsRaw },
    enumerable: false,
    configurable: true
  });
  return resultado;
};

const formatearRecetaIngrediente = (rd) => {
  const insumoObj = rd?.products_acopio || {};
  const tm = insumoObj.type_measure || {};
  const cantidadNum = Number(rd?.cantidad);
  const valueFactor = Number(tm.value);
  let cantidadEquivalente = null;
  if (Number.isFinite(cantidadNum) && cantidadNum > 0 && Number.isFinite(valueFactor) && valueFactor > 0 && cantidadNum < 1 && tm.code_menor) {
    cantidadEquivalente = `${Math.round(cantidadNum * valueFactor)} ${tm.code_menor}`;
  }
  return {
    insumo: insumoObj.name || null,
    cantidad: rd?.cantidad ?? null,
    unidad: tm.code || tm.name || null,
    cantidad_equivalente: cantidadEquivalente,
    stock_actual_insumo: insumoObj.quantity ?? null
  };
};

const resumenGastoPorId = async (gastoId) => {
  if (!gastoId) return null;
  const res = await gastos.getById(gastoId);
  const g = res?.success ? res.data : null;
  if (!g) return null;
  return {
    concepto: g.concepto || null,
    valor: Number(g.valor) || 0,
    metodo_pago: g.metodo_pago || null,
    fecha: g.fecha_gasto || null,
    proveedor: g.proveedor?.name || null
  };
};

const resumenMovAlmacenPorId = async (movId) => {
  if (!movId) return null;
  const res = await movimientosAlmacen.getById(movId);
  const m = res?.success ? res.data : null;
  if (!m) return null;
  return {
    codigo: m.codigo || null,
    tipo: m.type || null,
    estado: m.estado || null,
    fecha: m.fecha || null,
    numero_orden: m.numero_orden || null,
    total: Number(m.total) || 0,
    metodo_pago: m.metodo_pago || null
  };
};

const resumenMovAcopioPorId = async (movId) => {
  if (!movId) return null;
  const res = await movimientosAcopio.getById(movId);
  const m = res?.success ? res.data : null;
  if (!m) return null;
  return {
    codigo: m.codigo || null,
    tipo: m.type || null,
    estado: m.estado || null,
    fecha: m.date || m.fecha || null,
    producto: m.product?.name || null,
    cantidad: Number(m.quantity) || 0,
    unidad: m.product?.type_measure?.code || null
  };
};

const resumenPedidoAcopioPorId = async (pedId) => {
  if (!pedId) return null;
  const res = await pedidosAcopio.getById(pedId);
  const p = res?.success ? res.data : null;
  if (!p) return null;
  return {
    codigo: p.codigo || null,
    numero_pedido: p.numero_pedido || null,
    estado: p.estado || null,
    estado_entrega: p.estado_entrega || null,
    producto: p.producto_acopio?.name || null,
    cantidad: Number(p.cantidad) || 0,
    tipo_medida: p.tipo_medida || null
  };
};

const procesarRegistrosProduccionDamabrava = async ({
  items = [],
  branchId,
  filtros = {},
  incluirDetalle = false,
  incluirProductosLista = true,
  incluirResponsable = false,
  rangoInfo,
  onProgress
}) => {
  let filtrados = items;
  if (filtros.solo_ingresos_parciales === true || filtros.solo_ingresos_parciales === 'true') {
    filtrados = filtrados.filter((r) => {
      const verificada = Number(r.cantidad_verificada) || 0;
      const ingresada = Number(r.cantidad_ingresada) || 0;
      return ingresada > 0 && (r.estado === 'verificado' || (verificada > 0 && ingresada < verificada));
    });
  }

  const mapeados = filtrados.map((r) => {
    const verificada = Number(r.cantidad_verificada);
    const ingresada = Number(r.cantidad_ingresada);
    const pendienteIngreso = Number.isFinite(verificada) && Number.isFinite(ingresada) && verificada > 0
      ? Math.max(0, Math.round((verificada - ingresada) * 100) / 100)
      : null;

    return {
      id: r.id,
      sucursal_id: r.sucursal_id || r.sucursal?.id || branchId || null,
      fecha: r.fecha,
      fecha_verificado: r.fecha_verificado || null,
      estado: r.estado,
      proceso: r.proceso || null,
      lote: r.lote ?? null,
      microondas: r.microondas ?? null,
      vencimiento: r.vencimiento || null,
      producto: r.producto_almacen?.name || null,
      ...(incluirResponsable ? { sucursal: r.sucursal?.name || null } : {}),
      terminados: r.terminados ?? null,
      cantidad_verificada: r.cantidad_verificada ?? null,
      cantidad_ingresada: r.cantidad_ingresada ?? null,
      pendiente_por_ingresar: pendienteIngreso,
      envases_terminados: r.envases_terminados ?? null,
      observaciones: r.observaciones || null,
      ...(incluirResponsable ? { responsable: obtenerNombreResponsable(r) } : {})
    };
  });

  const itemsRecortados = filtrados.slice(0, LIMITE_FILAS_IA);
  let recortados = mapeados.slice(0, LIMITE_FILAS_IA);

  if (incluirDetalle && recortados.length > 0) {
    recortados = await enriquecerConDetalles(
      recortados,
      LIMITE_DETALLE,
      async (reg) => {
        if (reg.estado === 'pendiente' || !reg.sucursal_id) return null;
        const det = await movimientosAlmacen.getByProduccionDamabrava(reg.id, reg.sucursal_id);
        if (!det?.success) return null;
        const activos = (det.data || []).filter((m) => m.estado !== 'anulado');
        const listaIngresos = activos.map((m) => ({
          codigo: m.codigo || null,
          fecha: m.fecha || null,
          cantidad: Array.isArray(m.productos)
            ? m.productos.reduce((s, p) => s + (Number(p.cantidad) || 0), 0)
            : 0,
          observaciones: m.observaciones || null
        }));
        return {
          cantidad_movimientos_ingreso: listaIngresos.length,
          ...(incluirProductosLista !== false ? { movimientos_ingreso: listaIngresos } : {})
        };
      },
      onProgress,
      'Obteniendo ingresos de producción Damabrava'
    );
  }

  const registrosLimpios = recortados.map(({ id, sucursal_id, ...resto }) => resto);
  return adjuntarMetaAccion({
    total_coincidencias: mapeados.length,
    mostrados: registrosLimpios.length,
    por_estado: resumirPorEstado(mapeados),
    incluye_detalle_ingresos: Boolean(incluirDetalle),
    rango_fecha: rangoInfo,
    filtros_aplicados: filtros,
    registros: registrosLimpios
  }, 'registro_damabrava', itemsRecortados);
};

const METODOS_GET = {
  'clients.getAll': async ({ branchId, filtros = {}, incluirDetalle = false, onProgress }) => {
    requerirBranchId(branchId);
    onProgress?.('Consultando clientes con filtros...');

    const isActive = filtros.is_active !== undefined ? filtros.is_active : null;
    const raw = await clients.getAll(branchId, isActive);
    const { exactos, sugerencias } = filtrarConSugerencias(
      raw || [],
      filtros.search,
      (c) => c.name,
      (c) => [c.phone, c.description, c.description_location]
    );

    const lista = [...exactos].sort((a, b) => {
      const cmp = String(a.name || '').localeCompare(String(b.name || ''), 'es');
      return filtros.sort_order === 'desc' ? -cmp : cmp;
    });

    const itemsRecortados = lista.slice(0, LIMITE_FILAS_IA);
    let registros = itemsRecortados.map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone || null,
      description: c.description || null,
      description_location: c.description_location || null,
      location: c.location || null,
      total_orders: c.total_orders ?? 0,
      fee_porcentaje: c.fee ?? 0,
      is_active: c.is_active !== false,
      created_at: c.created_at || null
    }));

    if (incluirDetalle && registros.length > 0) {
      registros = await enriquecerConDetalles(
        registros,
        LIMITE_DETALLE,
        async (cli) => {
          const res = await deudas.getSaldoPendienteByCliente(cli.id);
          if (!res?.success) return null;
          return { saldo_pendiente_deuda: Number(res.data?.saldo_pendiente) || 0 };
        },
        onProgress,
        'Calculando deuda pendiente de clientes'
      );
    }

    const registrosLimpios = registros.map(({ id, ...resto }) => resto);
    return adjuntarMetaAccion({
      total_coincidencias: lista.length,
      mostrados: registrosLimpios.length,
      incluye_deuda: Boolean(incluirDetalle),
      sugerencias_similares: sugerencias,
      filtros_aplicados: filtros,
      registros: registrosLimpios
    }, 'cliente', itemsRecortados);
  },

  'proveedores.getAll': async ({ branchId, filtros = {}, incluirDetalle = false, onProgress }) => {
    requerirBranchId(branchId);
    onProgress?.('Consultando proveedores con filtros...');

    const raw = await proveedores.getAll(branchId);
    const { exactos, sugerencias } = filtrarConSugerencias(
      raw || [],
      filtros.search,
      (p) => p.name,
      (p) => [p.phone, p.description]
    );

    const lista = [...exactos].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'es'));

    const itemsRecortados = lista.slice(0, LIMITE_FILAS_IA);
    let registros = itemsRecortados.map((p) => ({
      id: p.id,
      name: p.name,
      phone: p.phone || null,
      description: p.description || null,
      calification: p.calification ?? null,
      created_at: p.created_at || null
    }));

    if (incluirDetalle && registros.length > 0) {
      registros = await enriquecerConDetalles(
        registros,
        LIMITE_DETALLE,
        async (prov) => {
          const [resTotal, resProd, resCompras] = await Promise.all([
            gastos.getTotalByProveedor(prov.id),
            proveedores.getCantidadProductosByProveedor(prov.id),
            gastos.getUltimasComprasAcopioByProveedor(prov.id, 5)
          ]);
          return {
            total_compras_registradas: resTotal?.success ? (resTotal.data?.total_compras ?? 0) : 0,
            cantidad_productos: resProd?.success ? (resProd.data?.cantidad_productos ?? 0) : 0,
            ultimas_compras_acopio: resCompras?.success ? (resCompras.data || []) : []
          };
        },
        onProgress,
        'Consultando compras y fórmula de proveedores'
      );
    }

    const registrosLimpios = registros.map(({ id, ...resto }) => resto);
    return adjuntarMetaAccion({
      total_coincidencias: lista.length,
      mostrados: registrosLimpios.length,
      incluye_detalle: Boolean(incluirDetalle),
      sugerencias_similares: sugerencias,
      filtros_aplicados: filtros,
      registros: registrosLimpios
    }, 'proveedor', itemsRecortados);
  },

  'gastos.getUltimasComprasAcopioByProveedor': async ({ branchId, filtros = {}, onProgress }) => {
    requerirBranchId(branchId);
    const nombre = filtros.proveedor_nombre || filtros.search;
    if (!nombre) {
      throw new Error('Indica el nombre del proveedor para consultar sus compras.');
    }

    const { idsExactos, sugerencias } = await buscarEntidadConSugerenciasSQL({
      tabla: 'suppliers',
      branchCol: 'branch_id',
      branchId,
      nombre,
      onProgress,
      etiqueta: 'proveedor'
    });

    if (!idsExactos || idsExactos.length === 0) {
      return {
        total_coincidencias: 0,
        sugerencias_similares: sugerencias,
        filtros_aplicados: filtros,
        ultimas_compras: []
      };
    }

    const proveedorId = idsExactos[0];
    onProgress?.('Consultando compras registradas del proveedor...');
    const [resTotal, resCompras] = await Promise.all([
      gastos.getTotalByProveedor(proveedorId),
      gastos.getUltimasComprasAcopioByProveedor(proveedorId, 10)
    ]);

    return {
      filtros_aplicados: filtros,
      total_compras_registradas: resTotal?.success ? resTotal.data?.total_compras : 0,
      ultimas_compras: resCompras?.success ? resCompras.data : []
    };
  },

  'personal.getAll': async ({ branchId, empresaId, filtros = {}, onProgress }) => {
    const empId = await requerirEmpresaId(empresaId, branchId);
    onProgress?.('Consultando personal, permisos y módulos asignados...');

    const raw = await Personal.getAll(empId);
    let base = raw || [];

    if (filtros.is_active === 'true' || filtros.is_active === true) {
      base = base.filter((p) => p.is_active !== false);
    } else if (filtros.is_active === 'false' || filtros.is_active === false) {
      base = base.filter((p) => p.is_active === false);
    }

    const { exactos, sugerencias } = filtrarConSugerencias(
      base,
      filtros.search,
      (p) => `${p.first_name || ''} ${p.last_name || ''}`.trim(),
      (p) => [p.cargo, p.email, p.sucursal?.name]
    );

    const itemsRecortados = exactos.slice(0, LIMITE_FILAS_IA);
    return adjuntarMetaAccion({
      total_coincidencias: exactos.length,
      mostrados: itemsRecortados.length,
      sugerencias_similares: sugerencias,
      filtros_aplicados: filtros,
      registros: itemsRecortados.map((p) => ({
        nombre: `${p.first_name || ''} ${p.last_name || ''}`.trim(),
        email: p.email || null,
        phone: p.phone || null,
        cargo: p.cargo || p.cargos?.name || null,
        sucursal: p.sucursal?.name || null,
        superior_inmediato: p.superior_inmediato || null,
        is_active: p.is_active !== false,
        created_at: p.created_at || null,
        permisos: p.permisos || {},
        modulos_asignados: Array.isArray(p.modules)
          ? p.modules.map((m) => ({
              modulo: m.modulos?.name || m.modulos?.clave || null,
              accion: m.name || null
            }))
          : []
      }))
    }, 'personal', itemsRecortados);
  },

  'productsAlmacen.getAll': async ({ branchId, empresaId, filtros = {}, onProgress }) => {
    requerirBranchId(branchId);
    const empId = await requerirEmpresaId(empresaId, branchId);
    const sortOrder = filtros.sort_order || 'name_asc';
    const ocultarStockCero = sortOrder === 'stock_gt_0';
    const categoryId = filtros.category_name
      ? await buscarCategoriaIdPorNombre('category_almacen', empId, filtros.category_name, onProgress)
      : null;

    if (filtros.category_name && !categoryId) {
      return { total_coincidencias: 0, mostrados: 0, filtros_aplicados: filtros, registros: [] };
    }

    const terminoPrincipal = limpiarTerminoBusquedaProducto(filtros.search);
    let { items } = await paginarDe30En30(
      (page, limit) => productsAlmacen.getAll(
        empId,
        branchId,
        [],
        ocultarStockCero,
        page,
        limit,
        terminoPrincipal,
        categoryId,
        sortOrder
      ),
      onProgress,
      'almacén'
    );

    // Si buscó con término y no encontró por nombre, intentar por código de barras o sugerencias de raíz corta
    let sugerencias = [];
    if (items.length === 0 && filtros.search) {
      const { items: todos } = await paginarDe30En30(
        (page, limit) => productsAlmacen.getAll(empId, branchId, [], ocultarStockCero, page, limit, null, categoryId, sortOrder),
        onProgress,
        'almacén'
      );
      const busqNorm = normalizarTexto(filtros.search);
      const porBarcode = todos.filter((p) => p.codigo_barras && normalizarTexto(p.codigo_barras).includes(busqNorm));
      if (porBarcode.length > 0) {
        items = porBarcode;
      } else {
        const resSim = filtrarConSugerencias(
          todos,
          filtros.search,
          (p) => p.name,
          (p) => [
            p.description,
            p.codigo_barras,
            ...(Array.isArray(p.recetas)
              ? p.recetas.flatMap((r) => (r.recetas_detalle || []).map((rd) => rd.products_acopio?.name).filter(Boolean))
              : [])
          ]
        );
        if (resSim.exactos.length > 0) {
          items = resSim.exactos;
        } else {
          sugerencias = resSim.sugerencias;
        }
      }
    }

    const stockTotal = items.reduce((acc, p) => acc + (Number(p.stock) || 0), 0);
    const itemsRecortados = items.slice(0, LIMITE_FILAS_IA);
    return adjuntarMetaAccion({
      total_coincidencias: items.length,
      mostrados: itemsRecortados.length,
      stock_total_coincidencias: Math.round(stockTotal * 100) / 100,
      sin_stock: items.filter((p) => (Number(p.stock) || 0) <= 0).length,
      bajo_stock_minimo: items.filter((p) => p.stock_minimo && (Number(p.stock) || 0) <= Number(p.stock_minimo)).length,
      sugerencias_similares: sugerencias,
      filtros_aplicados: filtros,
      registros: itemsRecortados.map((p) => ({
        name: p.name,
        description: p.description || null,
        codigo_barras: p.codigo_barras || null,
        stock: Number(p.stock) || 0,
        stock_minimo: p.stock_minimo ?? null,
        costo_produccion: p.costo_produccion ?? null,
        grup: p.grup ?? null,
        categorias: Array.isArray(p.category_names) && p.category_names.length > 0
          ? p.category_names
          : (p.category_almacen?.name ? [p.category_almacen.name] : []),
        es_asociado: Boolean(p.es_asociado),
        precios: Array.isArray(p.price_product)
          ? p.price_product.map((pr) => ({ tipo: pr.prices_types?.name || null, valor: pr.valor }))
          : [],
        receta: Array.isArray(p.recetas) && p.recetas.length > 0
          ? p.recetas.map((r) => ({
              descripcion: r.descripcion || null,
              ingredientes: (r.recetas_detalle || []).map(formatearRecetaIngrediente)
            }))
          : null
      }))
    }, 'producto_almacen', itemsRecortados);
  },

  'productsAcopio.getAll': async ({ branchId, empresaId, filtros = {}, onProgress }) => {
    const empId = await requerirEmpresaId(empresaId, branchId);
    const sortOrder = filtros.sort_order || 'name_asc';
    const categoryId = filtros.category_name
      ? await buscarCategoriaIdPorNombre('category_acopio', empId, filtros.category_name, onProgress)
      : null;

    if (filtros.category_name && !categoryId) {
      return { total_coincidencias: 0, mostrados: 0, filtros_aplicados: filtros, registros: [] };
    }

    const terminoPrincipal = limpiarTerminoBusquedaProducto(filtros.search);
    let { items } = await paginarDe30En30(
      (page, limit) => productsAcopio.getAll(
        empId,
        [],
        page,
        limit,
        terminoPrincipal,
        categoryId,
        sortOrder
      ),
      onProgress,
      'materia prima'
    );

    let sugerencias = [];
    if (items.length === 0 && filtros.search) {
      const { items: todos } = await paginarDe30En30(
        (page, limit) => productsAcopio.getAll(empId, [], page, limit, null, categoryId, sortOrder),
        onProgress,
        'materia prima'
      );
      const resSim = filtrarConSugerencias(
        todos,
        filtros.search,
        (p) => p.name,
        (p) => [
          p.description,
          ...(Array.isArray(p.recetas_acopio)
            ? p.recetas_acopio.flatMap((r) => (r.recetas_acopio_detalle || []).map((rd) => rd.products_acopio?.name).filter(Boolean))
            : [])
        ]
      );
      if (resSim.exactos.length > 0) {
        items = resSim.exactos;
      } else {
        sugerencias = resSim.sugerencias;
      }
    }

    const stockTotal = items.reduce((acc, p) => acc + (Number(p.quantity ?? p.stock) || 0), 0);
    const itemsRecortados = items.slice(0, LIMITE_FILAS_IA);
    return adjuntarMetaAccion({
      total_coincidencias: items.length,
      mostrados: itemsRecortados.length,
      stock_total_coincidencias: Math.round(stockTotal * 100) / 100,
      sugerencias_similares: sugerencias,
      filtros_aplicados: filtros,
      registros: itemsRecortados.map((p) => ({
        name: p.name,
        description: p.description || null,
        stock: Number(p.quantity ?? p.stock) || 0,
        stock_minimo: p.stock_minimo ?? null,
        unidad: p.type_measure?.name || null,
        unidad_codigo: p.type_measure?.code || null,
        categoria: p.category?.name || p.category_acopio?.name || null,
        recetas: Array.isArray(p.recetas_acopio) && p.recetas_acopio.length > 0
          ? p.recetas_acopio.map((r) => ({
              descripcion: r.description || null,
              ingredientes: (r.recetas_acopio_detalle || []).map(formatearRecetaIngrediente)
            }))
          : null
      }))
    }, 'producto_acopio', itemsRecortados);
  },

  'movimientosAlmacen.getAll': async ({ branchId, filtros = {}, incluirDetalle = false, incluirProductosLista = true, onProgress }) => {
    requerirBranchId(branchId);
    const searchLimpio = prepararSearchAlmacen(filtros.search);
    const { filtroFecha, rangoInfo } = resolverRangoFechaConSearch(filtros.fecha, searchLimpio);

    let clienteId = null;
    if (filtros.cliente_nombre) {
      const { idsExactos, sugerencias } = await buscarEntidadConSugerenciasSQL({
        tabla: 'clients',
        branchCol: 'branch_id',
        branchId,
        nombre: filtros.cliente_nombre,
        onProgress,
        etiqueta: 'cliente'
      });
      if (!idsExactos || idsExactos.length === 0) {
        return {
          total_coincidencias: 0,
          mostrados: 0,
          sugerencias_similares: sugerencias,
          rango_fecha: rangoInfo,
          filtros_aplicados: filtros,
          registros: []
        };
      }
      clienteId = idsExactos.join(',');
    }

    const { items } = await paginarDe30En30(
      (page, limit) => movimientosAlmacen.getAll(
        branchId,
        page,
        limit,
        filtros.tipo || null,
        filtros.estado || null,
        filtros.sort_order || 'fecha_desc',
        searchLimpio,
        clienteId,
        filtroFecha
      ),
      onProgress,
      'movimientos de almacén'
    );

    const registros = items.map((m) => ({
      id: m.id,
      codigo: m.codigo || null,
      type: m.type,
      estado: m.estado,
      fecha: m.fecha,
      numero_orden: m.numero_orden || null,
      agrupado: m.agrupado ?? null,
      concepto: m.concepto || null,
      observaciones: m.observaciones || null,
      descuento: m.descuento ?? null,
      aumento: m.aumento ?? null,
      porcentaje: m.porcentaje ?? null,
      total: Number(m.total) || 0,
      metodo_pago: m.metodo_pago || null,
      tipo_precio: m.precio?.name || null,
      cliente: m.cliente?.name || null,
      proveedor: m.proveedor?.name || null,
      sucursal: m.sucursal?.name || null,
      responsable: obtenerNombreResponsable(m)
    }));

    const montoTotalValido = Math.round(
      registros.reduce((acc, m) => acc + (m.estado === 'anulado' ? 0 : m.total), 0) * 100
    ) / 100;
    const porEstado = resumirPorEstado(registros, 'total');

    let recortados = registros.slice(0, LIMITE_FILAS_IA);
    if (incluirDetalle && recortados.length > 0) {
      recortados = await enriquecerConDetalles(
        recortados,
        LIMITE_DETALLE,
        async (mov) => {
          const det = await movimientosAlmacen.getById(mov.id);
          if (!det?.success || !det.data) return null;
          const d = det.data;
          const listaProductos = (d.productos || []).map((p) => ({
            nombre: p.producto?.name || 'Producto',
            cantidad: Number(p.cantidad) || 0,
            precio_unitario: p.precio_unitario ?? p.precio ?? null,
            subtotal: p.subtotal ?? p.total ?? null
          }));
          const [deudaResumen, gastoResumen] = await Promise.all([
            d.deudas?.[0]?.id
              ? deudas.getById(d.deudas[0].id).then((r) => (r?.success && r.data ? {
                  concepto: r.data.concepto || null,
                  monto_total: Number(r.data.monto_total) || 0,
                  saldo_pendiente: Number(r.data.saldo_pendiente) || 0,
                  estado: r.data.estado || null,
                  fecha_vencimiento: r.data.fecha_vencimiento || null
                } : null)).catch(() => null)
              : null,
            d.gastos?.[0]?.id
              ? resumenGastoPorId(d.gastos[0].id).catch(() => null)
              : null
          ]);
          const pedidosVinculados = [
            ...(d.pedidos_entrada || []).map((p) => ({ tipo: 'entrada', codigo: p.codigo || null, numero_pedido: p.numero_pedido || null })),
            ...(d.pedidos_salida || []).map((p) => ({ tipo: 'salida', codigo: p.codigo || null, numero_pedido: p.numero_pedido || null }))
          ];
          return {
            codigo: d.codigo || mov.codigo || null,
            concepto: d.concepto || mov.concepto || null,
            observaciones: d.observaciones || mov.observaciones || null,
            descuento: d.descuento ?? mov.descuento ?? null,
            aumento: d.aumento ?? mov.aumento ?? null,
            ...(deudaResumen ? { deuda_asociada: deudaResumen } : {}),
            ...(gastoResumen ? { gasto_asociado: gastoResumen } : {}),
            ...(pedidosVinculados.length > 0 ? { pedidos_relacionados: pedidosVinculados } : {}),
            cantidad_productos: listaProductos.length,
            ...(incluirProductosLista !== false ? { productos: listaProductos } : {})
          };
        },
        onProgress,
        'Obteniendo productos de movimientos'
      );
    }

    const registrosLimpios = recortados.map(({ id, ...resto }) => resto);
    return adjuntarMetaAccion({
      total_coincidencias: registros.length,
      mostrados: registrosLimpios.length,
      monto_total_valido: montoTotalValido,
      por_estado: porEstado,
      incluye_detalle_productos: Boolean(incluirDetalle),
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      registros: registrosLimpios
    }, 'movimiento_almacen', items.slice(0, LIMITE_FILAS_IA));
  },

  'movimientosAlmacen.getTopClientesCompradores': async ({ branchId, filtros = {}, onProgress }) => {
    requerirBranchId(branchId);
    const { filtroFecha, rangoInfo } = resolverRangoFecha(filtros.fecha);
    onProgress?.('Consultando top 10 clientes compradores...');
    const res = await movimientosAlmacen.getTopClientesCompradores(branchId, filtroFecha, filtros.estado || 'finalizado');
    if (res?.success === false) throw new Error(res.message || 'Error al obtener top clientes');
    const topClientes = Array.isArray(res?.data)
      ? res.data.map(({ id, ...resto }) => resto)
      : [];
    return {
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      top_clientes: topClientes
    };
  },

  'movimientosAlmacen.getTopProductosVendidos': async ({ branchId, filtros = {}, onProgress }) => {
    requerirBranchId(branchId);
    const { filtroFecha, rangoInfo } = resolverRangoFecha(filtros.fecha);
    onProgress?.('Consultando top 10 productos más vendidos...');
    const res = await movimientosAlmacen.getTopProductosVendidos(branchId, filtroFecha, filtros.estado || 'finalizado');
    if (res?.success === false) throw new Error(res.message || 'Error al obtener top productos');
    const topProductos = Array.isArray(res?.data)
      ? res.data.map(({ id, ...resto }) => resto)
      : [];
    return {
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      top_productos: topProductos
    };
  },

  'movimientosAlmacen.getVentasAnuales': async ({ branchId, onProgress }) => {
    requerirBranchId(branchId);
    onProgress?.('Consultando resumen anual de ventas...');
    const res = await movimientosAlmacen.getVentasAnuales(branchId);
    if (res?.success === false) throw new Error(res.message || 'Error al obtener ventas anuales');
    return res?.data || {};
  },

  'movimientosAlmacen.getResumenBalance': async ({ branchId, filtros = {}, onProgress }) => {
    requerirBranchId(branchId);
    const { filtroFecha, rangoInfo } = resolverRangoFecha(filtros.fecha);
    onProgress?.('Consultando resumen de ventas filtrado...');
    const res = await movimientosAlmacen.getResumenBalance(branchId, filtros.tipo || 'salida', filtroFecha, filtros.estado || 'finalizado');
    if (res?.success === false) throw new Error(res.message || 'Error al obtener resumen de ventas');
    return { rango_fecha: rangoInfo, filtros_aplicados: filtros, ...(res?.data || {}) };
  },

  'movimientosAcopio.getAll': async ({ branchId, filtros = {}, incluirDetalle = false, onProgress }) => {
    requerirBranchId(branchId);
    const { filtroFecha, rangoInfo } = resolverRangoFecha(filtros.fecha);

    const terminoProducto = filtros.search ? limpiarTerminoBusquedaProducto(filtros.search) : null;
    const { items } = await paginarDe30En30(
      (page, limit) => movimientosAcopio.getAll(
        branchId,
        page,
        limit,
        filtros.tipo || null,
        filtros.estado || null,
        filtros.sort_order || 'fecha_desc',
        terminoProducto,
        null,
        filtroFecha
      ),
      onProgress,
      'movimientos de materia prima'
    );

    const registros = items.map((m) => ({
      id: m.id,
      gasto_id: m.gasto_id || null,
      restar_ingredientes: Boolean(m.restar_ingredientes),
      codigo: m.codigo || null,
      numero_orden: m.numero_orden || null,
      type: m.type,
      estado: m.estado,
      fecha: m.fecha || m.date,
      producto: m.product?.name || null,
      cantidad: m.quantity ?? null,
      unidad: m.product?.type_measure?.code || m.product?.type_measure?.name || null,
      total: Number(m.total ?? m.costo) || 0,
      metodo_pago: m.metodo_pago || null,
      observaciones: m.observations || m.observaciones || null,
      proveedor: m.proveedor?.name || null,
      cliente: m.cliente?.name || null,
      sucursal: m.sucursal?.name || null,
      responsable: obtenerNombreResponsable(m)
    }));

    let recortados = registros.slice(0, LIMITE_FILAS_IA);
    if (incluirDetalle && recortados.length > 0) {
      recortados = await enriquecerConDetalles(
        recortados,
        LIMITE_DETALLE,
        async (mov) => {
          const [det, consumosRes] = await Promise.all([
            movimientosAcopio.getById(mov.id).catch(() => null),
            mov.restar_ingredientes
              ? supabase
                  .from('movimientos_acopio')
                  .select('quantity, product:product_id(name, type_measure:type_measure_id(code))')
                  .eq('movimiento_entrada_id', mov.id)
                  .eq('type', 'consumo_receta')
              : null
          ]);
          const d = det?.success ? det.data : null;
          const gastoId = mov.gasto_id || d?.gastos?.[0]?.id || null;
          const pedidoId = d?.pedidos_entrada?.[0]?.id || null;
          const [gastoResumen, pedidoResumen] = await Promise.all([
            gastoId ? resumenGastoPorId(gastoId).catch(() => null) : null,
            pedidoId ? resumenPedidoAcopioPorId(pedidoId).catch(() => null) : null
          ]);
          const consumos = (consumosRes?.data || []).map((c) => ({
            insumo: c.product?.name || null,
            cantidad: Number(c.quantity) || 0,
            unidad: c.product?.type_measure?.code || null
          }));
          return {
            ...(gastoResumen ? { gasto_asociado: gastoResumen } : {}),
            ...(pedidoResumen ? { pedido_origen: pedidoResumen } : {}),
            ...(consumos.length > 0 ? { ingredientes_consumidos: consumos } : {})
          };
        },
        onProgress,
        'Obteniendo detalles vinculados de movimientos de materia prima'
      );
    }

    const registrosLimpios = recortados.map(({ id, gasto_id, ...resto }) => resto);
    const itemsRecortados = items.slice(0, LIMITE_FILAS_IA);
    return adjuntarMetaAccion({
      total_coincidencias: registros.length,
      mostrados: registrosLimpios.length,
      incluye_detalle: Boolean(incluirDetalle),
      por_estado: resumirPorEstado(registros, 'total'),
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      registros: registrosLimpios
    }, 'movimiento_acopio', itemsRecortados);
  },

  'pedidosAlmacen.getAll': async ({ branchId, filtros = {}, incluirDetalle = false, incluirProductosLista = true, onProgress }) => {
    requerirBranchId(branchId);
    const searchLimpio = prepararSearchAlmacen(filtros.search);
    const { filtroFecha, rangoInfo } = resolverRangoFechaConSearch(filtros.fecha, searchLimpio);

    const { items } = await paginarDe30En30(
      (page, limit) => pedidosAlmacen.getAll(
        branchId,
        page,
        limit,
        searchLimpio,
        filtros.estado || null,
        filtros.sort_order || 'fecha_desc',
        null,
        filtroFecha
      ),
      onProgress,
      'pedidos de almacén'
    );

    const registros = items.map((p) => ({
      id: p.id,
      movimiento_salida_id: p.movimiento_salida_id || null,
      movimiento_entrada_id: p.movimiento_entrada_id || null,
      codigo: p.codigo || (p.numero_pedido ? String(p.numero_pedido) : null),
      numero_pedido: p.numero_pedido || null,
      estado: p.estado,
      fecha: p.fecha,
      fecha_entregado: p.fecha_entregado || null,
      agrupado: p.agrupado ?? null,
      tipo_precio: p.precio?.name || null,
      sucursal: p.sucursal?.name || null,
      sucursal_destino: p.sucursal_destino?.name || null,
      observaciones: p.observaciones || null,
      metodo_pago: p.movimiento_salida?.metodo_pago || null,
      total: Number(p.total) || 0,
      cliente: p.cliente?.name || null,
      responsable: obtenerNombreResponsable(p)
    }));

    let recortados = registros.slice(0, LIMITE_FILAS_IA);
    if (incluirDetalle && recortados.length > 0) {
      recortados = await enriquecerConDetalles(
        recortados,
        LIMITE_DETALLE,
        async (ped) => {
          const [det, movSalida, movEntrada] = await Promise.all([
            pedidosAlmacen.getProductos(ped.id),
            resumenMovAlmacenPorId(ped.movimiento_salida_id).catch(() => null),
            resumenMovAlmacenPorId(ped.movimiento_entrada_id).catch(() => null)
          ]);
          if (!det?.success) return null;
          const listaProductos = (det.data || []).map((p) => ({
            nombre: p.producto_almacen?.name || 'Producto',
            cantidad: Number(p.cantidad) || 0,
            precio: p.precio_unitario ?? p.precio ?? null
          }));
          return {
            ...(movSalida ? { movimiento_salida: movSalida } : {}),
            ...(movEntrada ? { movimiento_entrada: movEntrada } : {}),
            cantidad_productos: listaProductos.length,
            ...(incluirProductosLista !== false ? { productos: listaProductos } : {})
          };
        },
        onProgress,
        'Obteniendo productos y movimientos de pedidos'
      );
    }

    const registrosLimpios = recortados.map(({ id, movimiento_salida_id, movimiento_entrada_id, ...resto }) => resto);
    const itemsConDestino = items.slice(0, LIMITE_FILAS_IA).map((p) => ({
      ...p,
      destino: String(p.sucursal_destino_id || '') === String(branchId)
    }));
    return adjuntarMetaAccion({
      total_coincidencias: registros.length,
      mostrados: registrosLimpios.length,
      por_estado: resumirPorEstado(registros, 'total'),
      incluye_detalle_productos: Boolean(incluirDetalle),
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      registros: registrosLimpios
    }, 'pedido_almacen', itemsConDestino);
  },

  'pedidosAlmacen.getPedidosAnuales': async ({ branchId, onProgress }) => {
    requerirBranchId(branchId);
    onProgress?.('Consultando resumen anual de pedidos...');
    const res = await pedidosAlmacen.getPedidosAnuales(branchId);
    if (res?.success === false) throw new Error(res.message || 'Error al obtener pedidos anuales');
    return res?.data || [];
  },

  'pedidosAcopio.getAll': async ({ branchId, empresaId, filtros = {}, incluirDetalle = false, onProgress }) => {
    const empId = await requerirEmpresaId(empresaId, branchId);
    const { filtroFecha, rangoInfo } = resolverRangoFecha(filtros.fecha);
    const terminoProducto = filtros.search ? limpiarTerminoBusquedaProducto(filtros.search) : null;

    const { items } = await paginarDe30En30(
      (page, limit) => pedidosAcopio.getAll(
        empId,
        page,
        limit,
        terminoProducto,
        filtros.estado || null,
        filtros.sort_order || 'fecha_desc',
        null,
        filtroFecha
      ),
      onProgress,
      'pedidos de materia prima'
    );

    const registros = items.map((p) => ({
      id: p.id,
      gasto_id: p.gasto_id || null,
      gasto_otros_id: p.gasto_otros_id || null,
      movimiento_entrada_id: p.movimiento_entrada_id || null,
      codigo: p.codigo || (p.numero_pedido ? String(p.numero_pedido) : null),
      numero_pedido: p.numero_pedido || null,
      estado: p.estado,
      estado_entrega: p.estado_entrega || null,
      fecha: p.fecha,
      fecha_entregado: p.fecha_entregado || null,
      producto: p.producto_acopio?.name || p.producto?.name || null,
      cantidad: p.cantidad ?? null,
      tipo_medida: p.tipo_medida || null,
      cantidad_entregada: p.cantidad_entregada ?? null,
      unidad_entregada: p.unidad_entregada || null,
      cantidad_piezas: p.cantidad_piezas ?? null,
      medida_piezas: p.medida_piezas || null,
      sucursal: p.sucursal?.name || null,
      observaciones: p.observaciones || null,
      responsable: obtenerNombreResponsable(p)
    }));

    let recortados = registros.slice(0, LIMITE_FILAS_IA);
    if (incluirDetalle && recortados.length > 0) {
      recortados = await enriquecerConDetalles(
        recortados,
        LIMITE_DETALLE,
        async (ped) => {
          const [gastoCompra, gastoTransporte, movEntrada] = await Promise.all([
            resumenGastoPorId(ped.gasto_id).catch(() => null),
            resumenGastoPorId(ped.gasto_otros_id).catch(() => null),
            resumenMovAcopioPorId(ped.movimiento_entrada_id).catch(() => null)
          ]);
          return {
            ...(gastoCompra ? { pago_compra: gastoCompra } : {}),
            ...(gastoTransporte ? { pago_transporte: gastoTransporte } : {}),
            ...(movEntrada ? { movimiento_entrada: movEntrada } : {})
          };
        },
        onProgress,
        'Obteniendo pagos y movimiento de pedidos de materia prima'
      );
    }

    const registrosLimpios = recortados.map(({ id, gasto_id, gasto_otros_id, movimiento_entrada_id, ...resto }) => resto);
    const itemsRecortados = items.slice(0, LIMITE_FILAS_IA);
    return adjuntarMetaAccion({
      total_coincidencias: registros.length,
      mostrados: registrosLimpios.length,
      incluye_detalle: Boolean(incluirDetalle),
      por_estado: resumirPorEstado(registros),
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      registros: registrosLimpios
    }, 'pedido_acopio', itemsRecortados);
  },

  'cotizaciones.getAll': async ({ branchId, filtros = {}, incluirDetalle = false, incluirProductosLista = true, onProgress }) => {
    requerirBranchId(branchId);
    const searchLimpio = prepararSearchAlmacen(filtros.search);
    const { filtroFecha, rangoInfo } = resolverRangoFechaConSearch(filtros.fecha, searchLimpio);

    let clienteId = null;
    if (filtros.cliente_nombre) {
      const { idsExactos, sugerencias } = await buscarEntidadConSugerenciasSQL({
        tabla: 'clients',
        branchCol: 'branch_id',
        branchId,
        nombre: filtros.cliente_nombre,
        onProgress,
        etiqueta: 'cliente'
      });
      if (!idsExactos || idsExactos.length === 0) {
        return {
          total_coincidencias: 0,
          mostrados: 0,
          sugerencias_similares: sugerencias,
          rango_fecha: rangoInfo,
          filtros_aplicados: filtros,
          registros: []
        };
      }
      clienteId = idsExactos[0];
    }

    const { items } = await paginarDe30En30(
      (page, limit) => cotizaciones.getAll(
        branchId,
        page,
        limit,
        filtros.estado || null,
        filtros.sort_order || 'fecha_desc',
        searchLimpio,
        clienteId,
        filtroFecha
      ),
      onProgress,
      'cotizaciones'
    );

    const registros = items.map((c) => ({
      id: c.id,
      codigo: c.codigo || (c.numero_cotizacion ? String(c.numero_cotizacion) : null),
      numero_cotizacion: c.numero_cotizacion || null,
      agrupado: c.agrupado ?? null,
      estado: c.estado,
      fecha: c.fecha,
      fecha_vencimiento: c.fecha_vencimiento || null,
      observaciones: c.observaciones || null,
      descuento: c.descuento ?? null,
      aumento: c.aumento ?? null,
      total: Number(c.total) || 0,
      cliente: c.cliente?.name || null,
      responsable: obtenerNombreResponsable(c)
    }));

    let recortados = registros.slice(0, LIMITE_FILAS_IA);
    if (incluirDetalle && recortados.length > 0) {
      recortados = await enriquecerConDetalles(
        recortados,
        LIMITE_DETALLE,
        async (cot) => {
          const det = await cotizaciones.getProductos(cot.id);
          if (!det?.success) return null;
          const listaProductos = (det.data || []).map((p) => ({
            nombre: p.producto?.name || 'Producto',
            cantidad: Number(p.cantidad) || 0,
            precio_unitario: p.precio_unitario ?? null
          }));
          return {
            cantidad_productos: listaProductos.length,
            ...(incluirProductosLista !== false ? { productos: listaProductos } : {})
          };
        },
        onProgress,
        'Obteniendo productos de cotizaciones'
      );
    }

    const registrosLimpios = recortados.map(({ id, ...resto }) => resto);
    return adjuntarMetaAccion({
      total_coincidencias: registros.length,
      mostrados: registrosLimpios.length,
      por_estado: resumirPorEstado(registros, 'total'),
      incluye_detalle_productos: Boolean(incluirDetalle),
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      registros: registrosLimpios
    }, 'cotizacion', items.slice(0, LIMITE_FILAS_IA));
  },

  'conteos.getAll': async ({ branchId, filtros = {}, incluirDetalle = false, incluirProductosLista = true, onProgress }) => {
    requerirBranchId(branchId);
    const { filtroFecha, rangoInfo } = resolverRangoFecha(filtros.fecha);

    onProgress?.('Consultando conteos con filtros...');
    const res = await conteos.getAll({ sucursal_id: branchId, tipo: filtros.tipo || null });
    if (res?.success === false) throw new Error(res.message || 'Error al obtener conteos');
    let items = Array.isArray(res?.data) ? res.data : (Array.isArray(res) ? res : []);

    items = items.filter((c) => {
      const f = extraerFechaBase(c.fecha || c.created_at);
      if (!f) return true;
      if (filtroFecha.inicio && f < filtroFecha.inicio) return false;
      if (filtroFecha.fin && f > filtroFecha.fin) return false;
      return true;
    });

    if (filtros.search) {
      const { exactos } = filtrarConSugerencias(items, filtros.search, (c) => c.codigo || '', (c) => [c.observaciones]);
      items = exactos;
    }

    let recortados = items.slice(0, LIMITE_FILAS_IA).map((c) => ({
      id: c.id,
      codigo: c.codigo || null,
      tipo: c.tipo,
      fecha: c.fecha || c.created_at,
      observaciones: c.observaciones || null,
      responsable: obtenerNombreResponsable(c)
    }));

    if (incluirDetalle && recortados.length > 0) {
      recortados = await enriquecerConDetalles(
        recortados,
        LIMITE_DETALLE,
        async (con) => {
          const det = await conteos.getDetalles(con.id);
          if (!det?.success) return null;
          const listaDetalles = (det.data || []).map((d) => ({
            producto: d.producto_almacen?.name || d.producto_acopio?.name || 'Producto',
            sistema: d.sistema,
            fisico: d.fisico,
            diferencia: Math.round(((Number(d.fisico) || 0) - (Number(d.sistema) || 0)) * 100) / 100,
            justificacion: d.justificacion || null
          }));
          return {
            cantidad_detalles: listaDetalles.length,
            ...(incluirProductosLista !== false ? { detalles: listaDetalles } : {})
          };
        },
        onProgress,
        'Obteniendo detalles de conteos'
      );
    }

    const registrosLimpios = recortados.map(({ id, ...resto }) => resto);
    return adjuntarMetaAccion({
      total_coincidencias: items.length,
      mostrados: registrosLimpios.length,
      incluye_detalle: Boolean(incluirDetalle),
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      registros: registrosLimpios
    }, 'conteo', items.slice(0, LIMITE_FILAS_IA));
  },

  'gastos.getAll': async ({ branchId, filtros = {}, incluirDetalle = false, onProgress }) => {
    requerirBranchId(branchId);
    const { filtroFecha, rangoInfo } = resolverRangoFecha(filtros.fecha);

    let proveedorId = null;
    if (filtros.proveedor_nombre) {
      const { idsExactos, sugerencias } = await buscarEntidadConSugerenciasSQL({
        tabla: 'suppliers',
        branchCol: 'branch_id',
        branchId,
        nombre: filtros.proveedor_nombre,
        onProgress,
        etiqueta: 'proveedor'
      });
      if (!idsExactos || idsExactos.length === 0) {
        return {
          total_coincidencias: 0,
          mostrados: 0,
          sugerencias_similares: sugerencias,
          rango_fecha: rangoInfo,
          filtros_aplicados: filtros,
          registros: []
        };
      }
      proveedorId = idsExactos[0];
    }

    const { items } = await paginarDe30En30(
      (page, limit) => gastos.getAll(
        page,
        limit,
        filtros.search || '',
        filtros.metodo_pago || null,
        proveedorId,
        filtros.sort_order || 'fecha_desc',
        branchId,
        filtroFecha
      ),
      onProgress,
      'gastos y pagos'
    );

    const registros = items.map((g) => ({
      id: g.id,
      movimiento_entrada_id: g.movimiento_entrada_id || null,
      movimiento_acopio_entrada_id: g.movimiento_acopio_entrada_id || null,
      pedido_acopio_id: g.pedido_acopio_id || null,
      ...(g.codigo ? { codigo: g.codigo } : {}),
      concepto: g.concepto || g.descripcion || g.description || null,
      monto: Number(g.valor ?? g.monto ?? g.total) || 0,
      metodo_pago: g.metodo_pago || null,
      fecha: g.fecha_gasto || g.fecha || null,
      proveedor: g.proveedor?.name || null,
      responsable: obtenerNombreResponsable(g),
      vinculado_pedido_acopio: Boolean(g.pedido_acopio_id)
    }));

    let recortados = registros.slice(0, LIMITE_FILAS_IA);
    if (incluirDetalle && recortados.length > 0) {
      recortados = await enriquecerConDetalles(
        recortados,
        LIMITE_DETALLE,
        async (g) => {
          const [movAlmacen, movAcopio, pedAcopio] = await Promise.all([
            resumenMovAlmacenPorId(g.movimiento_entrada_id).catch(() => null),
            resumenMovAcopioPorId(g.movimiento_acopio_entrada_id).catch(() => null),
            resumenPedidoAcopioPorId(g.pedido_acopio_id).catch(() => null)
          ]);
          return {
            ...(movAlmacen ? { movimiento_almacen_origen: movAlmacen } : {}),
            ...(movAcopio ? { movimiento_acopio_origen: movAcopio } : {}),
            ...(pedAcopio ? { pedido_acopio_origen: pedAcopio } : {})
          };
        },
        onProgress,
        'Obteniendo origen vinculado de pagos'
      );
    }

    const registrosLimpios = recortados.map(({ id, movimiento_entrada_id, movimiento_acopio_entrada_id, pedido_acopio_id, ...resto }) => resto);
    const montoTotal = Math.round(registros.reduce((acc, g) => acc + g.monto, 0) * 100) / 100;
    const itemsRecortados = items.slice(0, LIMITE_FILAS_IA);

    return adjuntarMetaAccion({
      total_coincidencias: registros.length,
      mostrados: registrosLimpios.length,
      incluye_detalle: Boolean(incluirDetalle),
      monto_total_coincidencias: montoTotal,
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      registros: registrosLimpios
    }, 'pago', itemsRecortados);
  },

  'gastos.getResumenBalance': async ({ branchId, filtros = {}, onProgress }) => {
    requerirBranchId(branchId);
    const { filtroFecha, rangoInfo } = resolverRangoFecha(filtros.fecha);
    onProgress?.('Consultando resumen de gastos filtrado...');
    const res = await gastos.getResumenBalance(branchId, filtroFecha);
    if (res?.success === false) throw new Error(res.message || 'Error al obtener resumen de gastos');
    return { rango_fecha: rangoInfo, filtros_aplicados: filtros, ...(res?.data || {}) };
  },

  'gastos.getGastosAnuales': async ({ branchId, onProgress }) => {
    requerirBranchId(branchId);
    onProgress?.('Consultando gastos anuales...');
    const res = await gastos.getGastosAnuales(branchId);
    if (res?.success === false) throw new Error(res.message || 'Error al obtener gastos anuales');
    return res?.data || [];
  },

  'deudas.getAll': async ({ branchId, filtros = {}, incluirDetalle = false, onProgress }) => {
    requerirBranchId(branchId);
    const { filtroFecha, rangoInfo } = resolverRangoFecha(filtros.fecha);

    let clienteId = null;
    if (filtros.cliente_nombre) {
      const { idsExactos, sugerencias } = await buscarEntidadConSugerenciasSQL({
        tabla: 'clients',
        branchCol: 'branch_id',
        branchId,
        nombre: filtros.cliente_nombre,
        onProgress,
        etiqueta: 'cliente'
      });
      if (!idsExactos || idsExactos.length === 0) {
        return {
          total_coincidencias: 0,
          mostrados: 0,
          sugerencias_similares: sugerencias,
          rango_fecha: rangoInfo,
          filtros_aplicados: filtros,
          registros: []
        };
      }
      clienteId = idsExactos.join(',');
    }

    const { items } = await paginarDe30En30(
      (page, limit) => deudas.getAll(
        page,
        limit,
        filtros.search || '',
        filtros.estado || null,
        clienteId,
        filtros.sort_order || 'fecha_desc',
        branchId,
        filtroFecha
      ),
      onProgress,
      'deudas'
    );

    const registros = items.map((d) => ({
      id: d.id,
      movimiento_salida_id: d.movimiento_salida_id || null,
      ...(d.codigo ? { codigo: d.codigo } : {}),
      concepto: d.concepto || null,
      monto_total: Number(d.monto_total) || 0,
      saldo_pendiente: Number(d.saldo_pendiente) || 0,
      estado: d.estado || null,
      fecha_deuda: d.fecha_deuda || null,
      fecha_vencimiento: d.fecha_vencimiento || null,
      cliente: d.cliente?.name || null,
      sucursal_destino: d.sucursal_destino?.name || null,
      responsable: obtenerNombreResponsable(d)
    }));

    const montoTotal = Math.round(registros.reduce((acc, d) => acc + d.monto_total, 0) * 100) / 100;
    const saldoPendienteTotal = Math.round(registros.reduce((acc, d) => acc + d.saldo_pendiente, 0) * 100) / 100;

    let recortados = registros.slice(0, LIMITE_FILAS_IA);
    if (incluirDetalle && recortados.length > 0) {
      recortados = await enriquecerConDetalles(
        recortados,
        LIMITE_DETALLE,
        async (deuda) => {
          const [det, movOrigen] = await Promise.all([
            deudas.getPagosParciales(deuda.id),
            resumenMovAlmacenPorId(deuda.movimiento_salida_id).catch(() => null)
          ]);
          if (!det?.success && !movOrigen) return null;
          return {
            ...(movOrigen ? { movimiento_origen: movOrigen } : {}),
            pagos_parciales: (det?.data || []).map((p) => ({
              monto: Number(p.monto) || 0,
              fecha: p.fecha || null,
              detalle: p.detalle || null
            }))
          };
        },
        onProgress,
        'Obteniendo pagos parciales y movimiento de deudas'
      );
    }

    const registrosLimpios = recortados.map(({ id, movimiento_salida_id, ...resto }) => resto);
    return adjuntarMetaAccion({
      total_coincidencias: registros.length,
      mostrados: registrosLimpios.length,
      monto_total_coincidencias: montoTotal,
      saldo_pendiente_total_coincidencias: saldoPendienteTotal,
      por_estado: resumirPorEstado(registros, 'saldo_pendiente'),
      incluye_pagos_parciales: Boolean(incluirDetalle),
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      registros: registrosLimpios
    }, 'deuda', items.slice(0, LIMITE_FILAS_IA));
  },

  'deudas.getSaldoPendienteByCliente': async ({ branchId, filtros = {}, onProgress }) => {
    requerirBranchId(branchId);
    const nombre = filtros.cliente_nombre || filtros.search;
    if (!nombre) {
      throw new Error('Indica el nombre del cliente para consultar su saldo pendiente.');
    }

    const { idsExactos, sugerencias } = await buscarEntidadConSugerenciasSQL({
      tabla: 'clients',
      branchCol: 'branch_id',
      branchId,
      nombre,
      onProgress,
      etiqueta: 'cliente'
    });
    if (!idsExactos || idsExactos.length === 0) {
      return {
        total_coincidencias: 0,
        sugerencias_similares: sugerencias,
        filtros_aplicados: filtros,
        saldo_pendiente_total: 0
      };
    }

    onProgress?.('Calculando saldo pendiente total del cliente...');
    const res = await deudas.getSaldoPendienteByCliente(idsExactos[0]);
    if (res?.success === false) throw new Error(res.message || 'Error al calcular saldo pendiente');
    return {
      filtros_aplicados: filtros,
      ...(res?.data || {})
    };
  },

  'deudas.getResumenBalance': async ({ branchId, filtros = {}, onProgress }) => {
    requerirBranchId(branchId);
    const { filtroFecha, rangoInfo } = resolverRangoFecha(filtros.fecha);
    onProgress?.('Consultando saldo pendiente de deudas...');
    const res = await deudas.getResumenBalance(branchId, filtroFecha);
    if (res?.success === false) throw new Error(res.message || 'Error al obtener saldo de deudas');
    return { rango_fecha: rangoInfo, filtros_aplicados: filtros, ...(res?.data || {}) };
  },

  'balance.resumenGeneral': async ({ branchId, filtros = {}, onProgress }) => {
    requerirBranchId(branchId);
    const { filtroFecha, rangoInfo } = resolverRangoFecha(filtros.fecha);
    onProgress?.('Consultando resumen general de ventas, gastos y deudas...');
    const [resVentas, resGastos, resDeudas] = await Promise.all([
      movimientosAlmacen.getResumenBalance(branchId, 'salida', filtroFecha),
      gastos.getResumenBalance(branchId, filtroFecha),
      deudas.getResumenBalance(branchId, filtroFecha)
    ]);
    return {
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      ventas: resVentas?.success ? resVentas.data : null,
      gastos: resGastos?.success ? resGastos.data : null,
      deudas: resDeudas?.success ? resDeudas.data : null
    };
  },

  'registrosProduccionDamabrava.getAll': async ({ branchId, filtros = {}, incluirDetalle = false, incluirProductosLista = true, onProgress }) => {
    const { filtroFecha, rangoInfo } = resolverRangoFecha(filtros.fecha);

    const { items } = await paginarDe30En30(
      (page, limit) => registrosProduccionDamabrava.getAll(
        page,
        limit,
        filtros.estado || null,
        filtros.sort_order || 'fecha_desc',
        filtros.search || '',
        null,
        null,
        filtroFecha.inicio,
        filtroFecha.fin
      ),
      onProgress,
      'producción Damabrava'
    );

    return procesarRegistrosProduccionDamabrava({
      items,
      branchId,
      filtros,
      incluirDetalle,
      incluirProductosLista,
      incluirResponsable: true,
      rangoInfo,
      onProgress
    });
  },

  'registrosProduccionDamabrava.getByUser': async ({ branchId, user, filtros = {}, incluirDetalle = false, incluirProductosLista = true, onProgress }) => {
    if (!user?.id) {
      throw new Error('Se requiere la sesión del usuario para consultar Mi Producción.');
    }
    const { filtroFecha, rangoInfo } = resolverRangoFecha(filtros.fecha);

    const { items } = await paginarDe30En30(
      (page, limit) => registrosProduccionDamabrava.getByUser(
        user.id,
        user.type,
        page,
        limit,
        filtros.estado || null,
        filtros.sort_order || 'fecha_desc',
        filtros.search || '',
        filtroFecha.inicio,
        filtroFecha.fin
      ),
      onProgress,
      'mi producción Damabrava'
    );

    return procesarRegistrosProduccionDamabrava({
      items,
      branchId,
      filtros,
      incluirDetalle,
      incluirProductosLista,
      incluirResponsable: false,
      rangoInfo,
      onProgress
    });
  },

  'reglasProduccionDamabrava.getAll': async ({ branchId, empresaId, filtros = {}, onProgress }) => {
    const empId = await requerirEmpresaId(empresaId, branchId);
    onProgress?.('Consultando reglas de producción Damabrava...');
    const res = await reglasProduccionDamabrava.getAll(empId);
    if (res?.success === false) throw new Error(res.message || 'Error al obtener reglas de producción');

    let items = Array.isArray(res?.data) ? res.data : [];
    items = items.filter((r) => !r.empresa_id || String(r.empresa_id) === String(empId));

    let sugerencias = [];
    if (filtros.search) {
      const { exactos, sugerencias: sugs } = filtrarConSugerencias(
        items,
        filtros.search,
        (r) => r.producto_almacen?.name || r.contiene || '',
        (r) => [r.contiene]
      );
      items = exactos;
      sugerencias = sugs;
    }

    const itemsRecortados = items.slice(0, LIMITE_FILAS_IA);
    return adjuntarMetaAccion({
      total_coincidencias: items.length,
      mostrados: itemsRecortados.length,
      sugerencias_similares: sugerencias,
      filtros_aplicados: filtros,
      registros: itemsRecortados.map((r) => ({
        general: r.general,
        contiene: r.contiene || null,
        producto: r.producto_almacen?.name || null,
        desde_gramaje: r.desde_gramaje ?? null,
        hasta_gramaje: r.hasta_gramaje ?? null,
        cernido: r.cernido ?? null,
        sellado: r.sellado ?? null,
        envasado: r.envasado ?? null,
        etiquetado: r.etiquetado ?? null
      }))
    }, 'regla_damabrava', itemsRecortados);
  },

  'pagosDamabrava.getAll': async ({ branchId, empresaId, filtros = {}, incluirDetalle = false, incluirProductosLista = true, onProgress }) => {
    const empId = await requerirEmpresaId(empresaId, branchId);
    const estadoFiltro = filtros.estado && filtros.estado !== 'todos' ? filtros.estado : null;

    const { items } = await paginarDe30En30(
      (page, limit) => pagosDamabrava.getAll(empId, {
        page,
        limit,
        estado: estadoFiltro,
        search: filtros.search || null
      }),
      onProgress,
      'pagos Damabrava'
    );

    const registros = items.map((p) => ({
      id: p.id,
      fecha: p.fecha,
      fecha_inicio: p.fecha_inicio || null,
      fecha_fin: p.fecha_fin || null,
      estado: p.estado,
      responsable: p.responsable?.name || null,
      registrado_por: p.registrado_por?.name || null,
      cernido: p.cernido ?? 0,
      sellado: p.sellado ?? 0,
      envasado: p.envasado ?? 0,
      etiquetado: p.etiquetado ?? 0,
      extras: p.extras ?? 0,
      descuento: p.descuento ?? 0,
      aumento: p.aumento ?? 0,
      total_produccion: p.total_produccion ?? 0,
      total_con_ajustes: p.total_con_ajustes ?? 0
    }));

    let recortados = registros.slice(0, LIMITE_FILAS_IA);
    if (incluirDetalle && recortados.length > 0) {
      recortados = await enriquecerConDetalles(
        recortados,
        LIMITE_DETALLE,
        async (pago) => {
          const det = await pagosDamabrava.getRegistros(pago.id);
          if (!det?.success) return null;
          const listaRegistros = (det.data || []).map((r) => ({
            fecha: r.fecha || null,
            estado: r.estado || null,
            proceso: r.proceso || null,
            producto: r.producto_almacen?.name || null,
            terminados: r.terminados ?? null,
            cantidad_verificada: r.cantidad_verificada ?? null
          }));
          return {
            cantidad_registros_produccion: listaRegistros.length,
            ...(incluirProductosLista !== false ? { registros_produccion: listaRegistros } : {})
          };
        },
        onProgress,
        'Obteniendo registros de pagos Damabrava'
      );
    }

    const registrosLimpios = recortados.map(({ id, ...resto }) => resto);
    return adjuntarMetaAccion({
      total_coincidencias: registros.length,
      mostrados: registrosLimpios.length,
      por_estado: resumirPorEstado(registros, 'total_con_ajustes'),
      incluye_detalle_registros: Boolean(incluirDetalle),
      filtros_aplicados: filtros,
      registros: registrosLimpios
    }, 'pago_damabrava', items.slice(0, LIMITE_FILAS_IA));
  }
};

const limpiarCamposVacios = (obj) => {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return obj;
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === null || v === undefined) continue;
    out[k] = Array.isArray(v) ? v.map(limpiarCamposVacios) : v;
  }
  return out;
};

const existeMetodoGet = (metodoId) => Boolean(metodoId && Object.prototype.hasOwnProperty.call(METODOS_GET, metodoId));

const ejecutarMetodoGet = async ({ metodoId, branchId, empresaId, user = null, filtros = {}, incluirDetalle = false, incluirProductosLista = true, onProgress }) => {
  if (!existeMetodoGet(metodoId)) {
    throw new Error(`El método GET "${metodoId}" no existe o no está autorizado.`);
  }
  const resultado = await METODOS_GET[metodoId]({ branchId, empresaId, user, filtros, incluirDetalle, incluirProductosLista, onProgress });
  if (resultado && Array.isArray(resultado.registros)) {
    resultado.registros = resultado.registros.map(limpiarCamposVacios);
  }
  return resultado;
};

module.exports = {
  existeMetodoGet,
  ejecutarMetodoGet,
  resolverRangoFecha
};
