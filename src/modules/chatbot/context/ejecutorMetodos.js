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
const LIMITE_DETALLE = 10;
const LIMITE_FILAS_IA = 40;
const DIAS_VENTANA_DEFECTO = 30;

const normalizarTexto = (valor = '') => {
  return String(valor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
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

const buscarClienteIdsPorNombre = async (branchId, nombre, onProgress) => {
  if (!nombre || !branchId) return null;
  onProgress?.(`Buscando cliente "${nombre}" en filtros...`);
  const { data, error } = await supabase
    .from('clients')
    .select('id, name')
    .eq('branch_id', branchId)
    .ilike('name', `%${nombre}%`)
    .limit(10);
  if (error) throw new Error('Error al buscar cliente en filtro');
  return (data || []).map((c) => c.id);
};

const buscarProveedorIdsPorNombre = async (branchId, nombre, onProgress) => {
  if (!nombre || !branchId) return null;
  onProgress?.(`Buscando proveedor "${nombre}" en filtros...`);
  const { data, error } = await supabase
    .from('suppliers')
    .select('id, name')
    .eq('branch_id', branchId)
    .ilike('name', `%${nombre}%`)
    .limit(10);
  if (error) throw new Error('Error al buscar proveedor en filtro');
  return (data || []).map((p) => p.id);
};

const buscarCategoriaIdPorNombre = async (tabla, empresaId, nombre, onProgress) => {
  if (!nombre || !empresaId) return null;
  onProgress?.(`Buscando categoría "${nombre}"...`);
  const { data, error } = await supabase
    .from(tabla)
    .select('id, name')
    .eq('empresa_id', empresaId)
    .ilike('name', `%${nombre}%`)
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

const coincideBusqueda = (textoCampos, search) => {
  const searchNorm = normalizarTexto(search);
  if (!searchNorm) return true;
  const tokens = searchNorm.split(/\s+/).filter(Boolean);
  const completo = normalizarTexto(textoCampos.filter(Boolean).join(' '));
  return tokens.every((t) => completo.includes(t));
};

const METODOS_GET = {
  'clients.getAll': async ({ branchId, filtros = {}, onProgress }) => {
    requerirBranchId(branchId);
    onProgress?.('Consultando clientes con filtros...');

    const isActive = filtros.is_active !== undefined ? filtros.is_active : null;
    const raw = await clients.getAll(branchId, isActive);
    let lista = (raw || []).filter((c) =>
      coincideBusqueda([c.name, c.phone, c.description, c.description_location], filtros.search)
    );

    lista.sort((a, b) => {
      const cmp = String(a.name || '').localeCompare(String(b.name || ''), 'es');
      return filtros.sort_order === 'desc' ? -cmp : cmp;
    });

    return {
      total_coincidencias: lista.length,
      mostrados: Math.min(lista.length, LIMITE_FILAS_IA),
      filtros_aplicados: filtros,
      registros: lista.slice(0, LIMITE_FILAS_IA).map((c) => ({
        name: c.name,
        phone: c.phone || null,
        description: c.description || null,
        description_location: c.description_location || null,
        location: c.location || null,
        total_orders: c.total_orders ?? 0,
        fee_porcentaje: c.fee ?? 0,
        is_active: c.is_active !== false,
        created_at: c.created_at || null
      }))
    };
  },

  'proveedores.getAll': async ({ branchId, filtros = {}, onProgress }) => {
    requerirBranchId(branchId);
    onProgress?.('Consultando proveedores con filtros...');

    const raw = await proveedores.getAll(branchId);
    const lista = (raw || [])
      .filter((p) => coincideBusqueda([p.name, p.phone, p.description], filtros.search))
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'es'));

    return {
      total_coincidencias: lista.length,
      mostrados: Math.min(lista.length, LIMITE_FILAS_IA),
      filtros_aplicados: filtros,
      registros: lista.slice(0, LIMITE_FILAS_IA).map((p) => ({
        name: p.name,
        phone: p.phone || null,
        description: p.description || null,
        calification: p.calification ?? null,
        created_at: p.created_at || null
      }))
    };
  },

  'gastos.getUltimasComprasAcopioByProveedor': async ({ branchId, filtros = {}, onProgress }) => {
    requerirBranchId(branchId);
    const nombre = filtros.proveedor_nombre || filtros.search;
    if (!nombre) {
      throw new Error('Indica el nombre del proveedor para consultar sus compras.');
    }

    const ids = await buscarProveedorIdsPorNombre(branchId, nombre, onProgress);
    if (!ids || ids.length === 0) {
      return { total_coincidencias: 0, filtros_aplicados: filtros, ultimas_compras: [] };
    }

    const proveedorId = ids[0];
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
    let lista = raw || [];

    if (filtros.is_active === 'true' || filtros.is_active === true) {
      lista = lista.filter((p) => p.is_active !== false);
    } else if (filtros.is_active === 'false' || filtros.is_active === false) {
      lista = lista.filter((p) => p.is_active === false);
    }

    if (filtros.search) {
      lista = lista.filter((p) =>
        coincideBusqueda(
          [p.first_name, p.last_name, `${p.first_name || ''} ${p.last_name || ''}`, p.cargo, p.email, p.sucursal?.name],
          filtros.search
        )
      );
    }

    return {
      total_coincidencias: lista.length,
      mostrados: Math.min(lista.length, LIMITE_FILAS_IA),
      filtros_aplicados: filtros,
      registros: lista.slice(0, LIMITE_FILAS_IA).map((p) => ({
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
    };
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

    const { items } = await paginarDe30En30(
      (page, limit) => productsAlmacen.getAll(
        empId,
        branchId,
        [],
        ocultarStockCero,
        page,
        limit,
        filtros.search || null,
        categoryId,
        sortOrder
      ),
      onProgress,
      'almacén'
    );

    const stockTotal = items.reduce((acc, p) => acc + (Number(p.stock) || 0), 0);
    return {
      total_coincidencias: items.length,
      mostrados: Math.min(items.length, LIMITE_FILAS_IA),
      stock_total_coincidencias: Math.round(stockTotal * 100) / 100,
      sin_stock: items.filter((p) => (Number(p.stock) || 0) <= 0).length,
      bajo_stock_minimo: items.filter((p) => p.stock_minimo && (Number(p.stock) || 0) <= Number(p.stock_minimo)).length,
      filtros_aplicados: filtros,
      registros: items.slice(0, LIMITE_FILAS_IA).map((p) => ({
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
              ingredientes: (r.recetas_detalle || []).map((rd) => ({
                insumo: rd.products_acopio?.name || null,
                cantidad: rd.cantidad ?? null,
                unidad: rd.products_acopio?.type_measure?.code || rd.products_acopio?.type_measure?.name || null
              }))
            }))
          : null
      }))
    };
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

    const { items } = await paginarDe30En30(
      (page, limit) => productsAcopio.getAll(
        empId,
        [],
        page,
        limit,
        filtros.search || null,
        categoryId,
        sortOrder
      ),
      onProgress,
      'materia prima'
    );

    const stockTotal = items.reduce((acc, p) => acc + (Number(p.quantity ?? p.stock) || 0), 0);
    return {
      total_coincidencias: items.length,
      mostrados: Math.min(items.length, LIMITE_FILAS_IA),
      stock_total_coincidencias: Math.round(stockTotal * 100) / 100,
      filtros_aplicados: filtros,
      registros: items.slice(0, LIMITE_FILAS_IA).map((p) => ({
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
              ingredientes: (r.recetas_acopio_detalle || []).map((rd) => ({
                insumo: rd.products_acopio?.name || null,
                cantidad: rd.cantidad ?? null,
                unidad: rd.products_acopio?.type_measure?.code || null
              }))
            }))
          : null
      }))
    };
  },

  'movimientosAlmacen.getAll': async ({ branchId, filtros = {}, incluirDetalle = false, onProgress }) => {
    requerirBranchId(branchId);
    const { filtroFecha, rangoInfo } = resolverRangoFecha(filtros.fecha);

    let clienteId = null;
    if (filtros.cliente_nombre) {
      const ids = await buscarClienteIdsPorNombre(branchId, filtros.cliente_nombre, onProgress);
      if (!ids || ids.length === 0) {
        return { total_coincidencias: 0, mostrados: 0, rango_fecha: rangoInfo, filtros_aplicados: filtros, registros: [] };
      }
      clienteId = ids.join(',');
    }

    const { items } = await paginarDe30En30(
      (page, limit) => movimientosAlmacen.getAll(
        branchId,
        page,
        limit,
        filtros.tipo || null,
        filtros.estado || null,
        filtros.sort_order || 'fecha_desc',
        filtros.search || null,
        clienteId,
        filtroFecha
      ),
      onProgress,
      'movimientos de almacén'
    );

    const registros = items.map((m) => ({
      id: m.id,
      type: m.type,
      estado: m.estado,
      fecha: m.fecha,
      numero_orden: m.numero_orden || null,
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
          return {
            concepto: d.concepto || mov.concepto || null,
            observaciones: d.observaciones || mov.observaciones || null,
            descuento: d.descuento ?? mov.descuento ?? null,
            aumento: d.aumento ?? mov.aumento ?? null,
            tiene_deuda_asociada: Boolean(d.deudas && d.deudas.length > 0),
            tiene_pedido_relacionado: Boolean(d.tiene_pedido_relacionado),
            productos: (d.productos || []).map((p) => ({
              nombre: p.producto?.name || 'Producto',
              cantidad: Number(p.cantidad) || 0,
              precio_unitario: p.precio_unitario ?? p.precio ?? null,
              subtotal: p.subtotal ?? p.total ?? null
            }))
          };
        },
        onProgress,
        'Obteniendo productos de movimientos'
      );
    }

    const registrosLimpios = recortados.map(({ id, ...resto }) => resto);
    return {
      total_coincidencias: registros.length,
      mostrados: registrosLimpios.length,
      monto_total_valido: montoTotalValido,
      por_estado: porEstado,
      incluye_detalle_productos: Boolean(incluirDetalle),
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      registros: registrosLimpios
    };
  },

  'movimientosAlmacen.getTopClientesCompradores': async ({ branchId, filtros = {}, onProgress }) => {
    requerirBranchId(branchId);
    const { filtroFecha, rangoInfo } = resolverRangoFecha(filtros.fecha);
    onProgress?.('Consultando top 10 clientes compradores...');
    const res = await movimientosAlmacen.getTopClientesCompradores(branchId, filtroFecha, filtros.estado || 'finalizado');
    if (res?.success === false) throw new Error(res.message || 'Error al obtener top clientes');
    return {
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      top_clientes: Array.isArray(res?.data) ? res.data : []
    };
  },

  'movimientosAlmacen.getTopProductosVendidos': async ({ branchId, filtros = {}, onProgress }) => {
    requerirBranchId(branchId);
    const { filtroFecha, rangoInfo } = resolverRangoFecha(filtros.fecha);
    onProgress?.('Consultando top 10 productos más vendidos...');
    const res = await movimientosAlmacen.getTopProductosVendidos(branchId, filtroFecha, filtros.estado || 'finalizado');
    if (res?.success === false) throw new Error(res.message || 'Error al obtener top productos');
    return {
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      top_productos: Array.isArray(res?.data) ? res.data : []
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

  'movimientosAcopio.getAll': async ({ branchId, filtros = {}, onProgress }) => {
    requerirBranchId(branchId);
    const { filtroFecha, rangoInfo } = resolverRangoFecha(filtros.fecha);

    const { items } = await paginarDe30En30(
      (page, limit) => movimientosAcopio.getAll(
        branchId,
        page,
        limit,
        filtros.tipo || null,
        filtros.estado || null,
        filtros.sort_order || 'fecha_desc',
        filtros.search || null,
        null,
        filtroFecha
      ),
      onProgress,
      'movimientos de materia prima'
    );

    const registros = items.map((m) => ({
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

    return {
      total_coincidencias: registros.length,
      mostrados: Math.min(registros.length, LIMITE_FILAS_IA),
      por_estado: resumirPorEstado(registros, 'total'),
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      registros: registros.slice(0, LIMITE_FILAS_IA)
    };
  },

  'pedidosAlmacen.getAll': async ({ branchId, filtros = {}, incluirDetalle = false, onProgress }) => {
    requerirBranchId(branchId);
    const { filtroFecha, rangoInfo } = resolverRangoFecha(filtros.fecha);

    const { items } = await paginarDe30En30(
      (page, limit) => pedidosAlmacen.getAll(
        branchId,
        page,
        limit,
        filtros.search || null,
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
      codigo: p.codigo || p.numero_pedido || p.id,
      numero_pedido: p.numero_pedido || null,
      estado: p.estado,
      fecha: p.fecha,
      fecha_entregado: p.fecha_entregado || null,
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
          const det = await pedidosAlmacen.getProductos(ped.id);
          if (!det?.success) return null;
          return {
            productos: (det.data || []).map((p) => ({
              nombre: p.producto_almacen?.name || 'Producto',
              cantidad: Number(p.cantidad) || 0,
              precio: p.precio_unitario ?? p.precio ?? null
            }))
          };
        },
        onProgress,
        'Obteniendo productos de pedidos'
      );
    }

    const registrosLimpios = recortados.map(({ id, ...resto }) => resto);
    return {
      total_coincidencias: registros.length,
      mostrados: registrosLimpios.length,
      por_estado: resumirPorEstado(registros, 'total'),
      incluye_detalle_productos: Boolean(incluirDetalle),
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      registros: registrosLimpios
    };
  },

  'pedidosAlmacen.getPedidosAnuales': async ({ branchId, onProgress }) => {
    requerirBranchId(branchId);
    onProgress?.('Consultando resumen anual de pedidos...');
    const res = await pedidosAlmacen.getPedidosAnuales(branchId);
    if (res?.success === false) throw new Error(res.message || 'Error al obtener pedidos anuales');
    return res?.data || [];
  },

  'pedidosAcopio.getAll': async ({ branchId, empresaId, filtros = {}, onProgress }) => {
    const empId = await requerirEmpresaId(empresaId, branchId);
    const { filtroFecha, rangoInfo } = resolverRangoFecha(filtros.fecha);

    const { items } = await paginarDe30En30(
      (page, limit) => pedidosAcopio.getAll(
        empId,
        page,
        limit,
        filtros.search || null,
        filtros.estado || null,
        filtros.sort_order || 'fecha_desc',
        null,
        filtroFecha
      ),
      onProgress,
      'pedidos de materia prima'
    );

    const registros = items.map((p) => ({
      codigo: p.codigo || p.id,
      estado: p.estado,
      fecha: p.fecha,
      fecha_entregado: p.fecha_entregado || null,
      producto: p.producto_acopio?.name || p.producto?.name || null,
      cantidad: p.cantidad ?? null,
      cantidad_entregada: p.cantidad_entregada ?? null,
      observaciones: p.observaciones || null,
      responsable: obtenerNombreResponsable(p)
    }));

    return {
      total_coincidencias: registros.length,
      mostrados: Math.min(registros.length, LIMITE_FILAS_IA),
      por_estado: resumirPorEstado(registros),
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      registros: registros.slice(0, LIMITE_FILAS_IA)
    };
  },

  'cotizaciones.getAll': async ({ branchId, filtros = {}, incluirDetalle = false, onProgress }) => {
    requerirBranchId(branchId);
    const { filtroFecha, rangoInfo } = resolverRangoFecha(filtros.fecha);

    let clienteId = null;
    if (filtros.cliente_nombre) {
      const ids = await buscarClienteIdsPorNombre(branchId, filtros.cliente_nombre, onProgress);
      if (!ids || ids.length === 0) {
        return { total_coincidencias: 0, mostrados: 0, rango_fecha: rangoInfo, filtros_aplicados: filtros, registros: [] };
      }
      clienteId = ids[0];
    }

    const { items } = await paginarDe30En30(
      (page, limit) => cotizaciones.getAll(
        branchId,
        page,
        limit,
        filtros.estado || null,
        filtros.sort_order || 'fecha_desc',
        filtros.search || null,
        clienteId,
        filtroFecha
      ),
      onProgress,
      'cotizaciones'
    );

    const registros = items.map((c) => ({
      id: c.id,
      codigo: c.codigo || c.id,
      numero_cotizacion: c.numero_cotizacion || null,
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
          return {
            productos: (det.data || []).map((p) => ({
              nombre: p.producto?.name || 'Producto',
              cantidad: Number(p.cantidad) || 0,
              precio_unitario: p.precio_unitario ?? null
            }))
          };
        },
        onProgress,
        'Obteniendo productos de cotizaciones'
      );
    }

    const registrosLimpios = recortados.map(({ id, ...resto }) => resto);
    return {
      total_coincidencias: registros.length,
      mostrados: registrosLimpios.length,
      por_estado: resumirPorEstado(registros, 'total'),
      incluye_detalle_productos: Boolean(incluirDetalle),
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      registros: registrosLimpios
    };
  },

  'conteos.getAll': async ({ branchId, filtros = {}, incluirDetalle = false, onProgress }) => {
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
      items = items.filter((c) => coincideBusqueda([c.codigo, c.observaciones], filtros.search));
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
          return {
            detalles: (det.data || []).map((d) => ({
              producto: d.producto_almacen?.name || d.producto_acopio?.name || 'Producto',
              sistema: d.sistema,
              fisico: d.fisico,
              justificacion: d.justificacion || null
            }))
          };
        },
        onProgress,
        'Obteniendo detalles de conteos'
      );
    }

    const registrosLimpios = recortados.map(({ id, ...resto }) => resto);
    return {
      total_coincidencias: items.length,
      mostrados: registrosLimpios.length,
      incluye_detalle: Boolean(incluirDetalle),
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      registros: registrosLimpios
    };
  },

  'gastos.getAll': async ({ branchId, filtros = {}, onProgress }) => {
    requerirBranchId(branchId);
    const { filtroFecha, rangoInfo } = resolverRangoFecha(filtros.fecha);

    let proveedorId = null;
    if (filtros.proveedor_nombre) {
      const ids = await buscarProveedorIdsPorNombre(branchId, filtros.proveedor_nombre, onProgress);
      if (!ids || ids.length === 0) {
        return { total_coincidencias: 0, mostrados: 0, rango_fecha: rangoInfo, filtros_aplicados: filtros, registros: [] };
      }
      proveedorId = ids[0];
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
      concepto: g.concepto || g.descripcion || g.description || null,
      monto: Number(g.valor ?? g.monto ?? g.total) || 0,
      metodo_pago: g.metodo_pago || null,
      fecha: g.fecha_gasto || g.fecha || null,
      proveedor: g.proveedor?.name || null,
      responsable: obtenerNombreResponsable(g),
      vinculado_pedido_acopio: Boolean(g.pedido_acopio_id)
    }));

    const montoTotal = Math.round(registros.reduce((acc, g) => acc + g.monto, 0) * 100) / 100;

    return {
      total_coincidencias: registros.length,
      mostrados: Math.min(registros.length, LIMITE_FILAS_IA),
      monto_total_coincidencias: montoTotal,
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      registros: registros.slice(0, LIMITE_FILAS_IA)
    };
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
      const ids = await buscarClienteIdsPorNombre(branchId, filtros.cliente_nombre, onProgress);
      if (!ids || ids.length === 0) {
        return { total_coincidencias: 0, mostrados: 0, rango_fecha: rangoInfo, filtros_aplicados: filtros, registros: [] };
      }
      clienteId = ids.join(',');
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
          const det = await deudas.getPagosParciales(deuda.id);
          if (!det?.success) return null;
          return {
            pagos_parciales: (det.data || []).map((p) => ({
              monto: Number(p.monto) || 0,
              fecha: p.fecha || null,
              detalle: p.detalle || null
            }))
          };
        },
        onProgress,
        'Obteniendo pagos parciales de deudas'
      );
    }

    const registrosLimpios = recortados.map(({ id, ...resto }) => resto);
    return {
      total_coincidencias: registros.length,
      mostrados: registrosLimpios.length,
      monto_total_coincidencias: montoTotal,
      saldo_pendiente_total_coincidencias: saldoPendienteTotal,
      por_estado: resumirPorEstado(registros, 'saldo_pendiente'),
      incluye_pagos_parciales: Boolean(incluirDetalle),
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      registros: registrosLimpios
    };
  },

  'deudas.getSaldoPendienteByCliente': async ({ branchId, filtros = {}, onProgress }) => {
    requerirBranchId(branchId);
    const nombre = filtros.cliente_nombre || filtros.search;
    if (!nombre) {
      throw new Error('Indica el nombre del cliente para consultar su saldo pendiente.');
    }

    const ids = await buscarClienteIdsPorNombre(branchId, nombre, onProgress);
    if (!ids || ids.length === 0) {
      return { total_coincidencias: 0, filtros_aplicados: filtros, saldo_pendiente_total: 0 };
    }

    onProgress?.('Calculando saldo pendiente total del cliente...');
    const res = await deudas.getSaldoPendienteByCliente(ids[0]);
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

  'registrosProduccionDamabrava.getAll': async ({ filtros = {}, onProgress }) => {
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

    const registros = items.map((r) => ({
      fecha: r.fecha,
      estado: r.estado,
      proceso: r.proceso || null,
      lote: r.lote ?? null,
      producto: r.producto_almacen?.name || null,
      sucursal: r.sucursal?.name || null,
      terminados: r.terminados ?? null,
      cantidad_verificada: r.cantidad_verificada ?? null,
      envases_terminados: r.envases_terminados ?? null,
      observaciones: r.observaciones || null,
      responsable: obtenerNombreResponsable(r)
    }));

    return {
      total_coincidencias: registros.length,
      mostrados: Math.min(registros.length, LIMITE_FILAS_IA),
      por_estado: resumirPorEstado(registros),
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      registros: registros.slice(0, LIMITE_FILAS_IA)
    };
  },

  'registrosProduccionDamabrava.getByUser': async ({ user, filtros = {}, onProgress }) => {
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

    const registros = items.map((r) => ({
      fecha: r.fecha,
      estado: r.estado,
      proceso: r.proceso || null,
      lote: r.lote ?? null,
      producto: r.producto_almacen?.name || null,
      terminados: r.terminados ?? null,
      cantidad_verificada: r.cantidad_verificada ?? null,
      envases_terminados: r.envases_terminados ?? null,
      observaciones: r.observaciones || null
    }));

    return {
      total_coincidencias: registros.length,
      mostrados: Math.min(registros.length, LIMITE_FILAS_IA),
      por_estado: resumirPorEstado(registros),
      rango_fecha: rangoInfo,
      filtros_aplicados: filtros,
      registros: registros.slice(0, LIMITE_FILAS_IA)
    };
  },

  'reglasProduccionDamabrava.getAll': async ({ branchId, empresaId, filtros = {}, onProgress }) => {
    const empId = await requerirEmpresaId(empresaId, branchId);
    onProgress?.('Consultando reglas de producción Damabrava...');
    const res = await reglasProduccionDamabrava.getAll(empId);
    if (res?.success === false) throw new Error(res.message || 'Error al obtener reglas de producción');

    let items = Array.isArray(res?.data) ? res.data : [];
    items = items.filter((r) => !r.empresa_id || String(r.empresa_id) === String(empId));

    if (filtros.search) {
      items = items.filter((r) => coincideBusqueda([r.producto_almacen?.name, r.contiene], filtros.search));
    }

    return {
      total_coincidencias: items.length,
      mostrados: Math.min(items.length, LIMITE_FILAS_IA),
      filtros_aplicados: filtros,
      registros: items.slice(0, LIMITE_FILAS_IA).map((r) => ({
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
    };
  },

  'pagosDamabrava.getAll': async ({ branchId, empresaId, filtros = {}, incluirDetalle = false, onProgress }) => {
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
          return {
            registros_produccion: (det.data || []).map((r) => ({
              fecha: r.fecha || null,
              estado: r.estado || null,
              proceso: r.proceso || null,
              producto: r.producto_almacen?.name || null,
              terminados: r.terminados ?? null,
              cantidad_verificada: r.cantidad_verificada ?? null
            }))
          };
        },
        onProgress,
        'Obteniendo registros de pagos Damabrava'
      );
    }

    const registrosLimpios = recortados.map(({ id, ...resto }) => resto);
    return {
      total_coincidencias: registros.length,
      mostrados: registrosLimpios.length,
      por_estado: resumirPorEstado(registros, 'total_con_ajustes'),
      incluye_detalle_registros: Boolean(incluirDetalle),
      filtros_aplicados: filtros,
      registros: registrosLimpios
    };
  }
};

const existeMetodoGet = (metodoId) => Boolean(metodoId && Object.prototype.hasOwnProperty.call(METODOS_GET, metodoId));

const ejecutarMetodoGet = async ({ metodoId, branchId, empresaId, user = null, filtros = {}, incluirDetalle = false, onProgress }) => {
  if (!existeMetodoGet(metodoId)) {
    throw new Error(`El método GET "${metodoId}" no existe o no está autorizado.`);
  }
  return METODOS_GET[metodoId]({ branchId, empresaId, user, filtros, incluirDetalle, onProgress });
};

module.exports = {
  existeMetodoGet,
  ejecutarMetodoGet,
  resolverRangoFecha
};
