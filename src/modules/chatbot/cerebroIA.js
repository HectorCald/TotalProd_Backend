const axios = require('axios');
const { obtenerFechaBolivia } = require('../../utils/fechaRangeHelper');
const EmailService = require('../../services/emailService');
const MODULES_CONTEXT = require('./context/modules');
const { TEMAS_COMPORTAMIENTO_DISPONIBLES, obtenerComportamientoPorClave } = require('./context/comportamientoModulos');
const { existeMetodoGet, ejecutarMetodoGet } = require('./context/ejecutorMetodos');

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const OPENROUTER_KEY_URL = 'https://openrouter.ai/api/v1/key';
const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
const MODELO_OPENROUTER = 'nvidia/nemotron-3.5-super-vl:free';
const MODELOS_RESPALDO_OPENROUTER = [
  'nvidia/nemotron-3-ultra-550b-a55b:free'
];
const MODELOS_OPENROUTER = [
  MODELO_OPENROUTER,
  ...MODELOS_RESPALDO_OPENROUTER.filter((m) => m && m !== MODELO_OPENROUTER)
];
const LIMITE_DIARIO_DEFECTO = 500;
const CORREO_ALERTA_MODELO = 'hi.hector20@gmail.com';
const CACHE_VERIFICACION_MODELO_MS = 5 * 60 * 1000;
const COOLDOWN_ALERTA_EMAIL_MS = 60 * 60 * 1000;
const TIMEOUT_MODELO_PRINCIPAL_MS = 35000;
const TIMEOUT_MODELO_RESPALDO_MS = 45000;

const emailService = new EmailService();

const estadosModelos = new Map();
const obtenerEstadoModelo = (modelo) => {
  if (!estadosModelos.has(modelo)) {
    estadosModelos.set(modelo, {
      verificadoEn: 0,
      esGratuito: true,
      bloqueado: false,
      motivoBloqueo: null,
      ultimaAlertaEn: 0,
      ultimoMotivoAlerta: null
    });
  }
  return estadosModelos.get(modelo);
};

const notificarAlertaModelo = async ({ modelo = MODELO_OPENROUTER, motivo, detalle }) => {
  const estado = obtenerEstadoModelo(modelo);
  const ahora = Date.now();
  const yaNotificadoReciente =
    estado.ultimoMotivoAlerta === motivo &&
    (ahora - estado.ultimaAlertaEn) < COOLDOWN_ALERTA_EMAIL_MS;

  if (yaNotificadoReciente) return;

  estado.ultimaAlertaEn = ahora;
  estado.ultimoMotivoAlerta = motivo;

  try {
    const res = await emailService.sendChatbotModelAlert({
      toEmail: CORREO_ALERTA_MODELO,
      modelo,
      motivo,
      detalle
    });
    console.log('[Chatbot] Alerta de modelo enviada por correo:', {
      destino: CORREO_ALERTA_MODELO,
      modelo,
      success: res?.success,
      error: res?.error || null
    });
  } catch (err) {
    console.error('[Chatbot] No se pudo enviar alerta de modelo por correo:', err.message);
  }
};

const esErrorModeloPagoONoDisponible = (status, detalle = '') => {
  const msg = String(detalle || '').toLowerCase();
  if (status === 402 || status === 404) return true;
  return (
    msg.includes('unavailable for free') ||
    msg.includes('paid version') ||
    msg.includes('insufficient credits') ||
    msg.includes('payment required') ||
    msg.includes('not a valid model') ||
    msg.includes('no endpoints found') ||
    msg.includes('model not found')
  );
};

const esErrorLimiteDiarioOpenRouter = (status, detalle = '') =>
  status === 429 && /free-models-per-day|daily/i.test(String(detalle || ''));

const esErrorRecuperableConRespaldo = (error, signal = null) => {
  if (signal?.aborted || error?.name === 'CanceledError' || error?.code === 'ERR_CANCELED') {
    return false;
  }
  const status = error?.response?.status || null;
  const detalle = error?.response?.data?.error?.message || error?.message || '';
  if (esErrorLimiteDiarioOpenRouter(status, detalle)) {
    return false;
  }
  if (status === 401 || status === 403) {
    return false;
  }
  if (esErrorModeloPagoONoDisponible(status, detalle)) {
    return true;
  }
  if (error?.code === 'ECONNABORTED' || error?.code === 'ETIMEDOUT') {
    return true;
  }
  if (!error?.response) {
    return true;
  }
  return status === 429 || status >= 500;
};

const verificarModeloIndividual = async (modelo, listaCatalogo = null, ahora = Date.now()) => {
  const estado = obtenerEstadoModelo(modelo);
  if (estado.bloqueado) {
    return { ok: false, motivo: estado.motivoBloqueo };
  }
  if (estado.verificadoEn > 0 && (ahora - estado.verificadoEn) < CACHE_VERIFICACION_MODELO_MS) {
    return { ok: estado.esGratuito, motivo: estado.motivoBloqueo };
  }
  if (!Array.isArray(listaCatalogo)) {
    return { ok: true, motivo: null };
  }

  const modeloInfo = listaCatalogo.find((m) => m.id === modelo);
  if (!modeloInfo) {
    const motivo = 'El modelo ya no está disponible en OpenRouter';
    estado.verificadoEn = ahora;
    estado.esGratuito = false;
    estado.bloqueado = true;
    estado.motivoBloqueo = motivo;
    await notificarAlertaModelo({
      modelo,
      motivo,
      detalle: `No se encontró el slug "${modelo}" en ${OPENROUTER_MODELS_URL}.`
    });
    return { ok: false, motivo };
  }

  const promptPrice = Number(modeloInfo.pricing?.prompt ?? -1);
  const completionPrice = Number(modeloInfo.pricing?.completion ?? -1);
  const sigueGratis = promptPrice === 0 && completionPrice === 0;

  estado.verificadoEn = ahora;
  estado.esGratuito = sigueGratis;

  if (!sigueGratis) {
    const motivo = 'El modelo dejó de ser gratuito y pasó a ser de pago';
    estado.bloqueado = true;
    estado.motivoBloqueo = motivo;
    await notificarAlertaModelo({
      modelo,
      motivo,
      detalle: `Pricing actual reportado por OpenRouter: prompt=${modeloInfo.pricing?.prompt}, completion=${modeloInfo.pricing?.completion}.`
    });
    return { ok: false, motivo };
  }

  return { ok: true, motivo: null };
};

const verificarModeloGratuito = async () => {
  const ahora = Date.now();
  const necesitaConsultarCatalogo = MODELOS_OPENROUTER.some((modelo) => {
    const est = obtenerEstadoModelo(modelo);
    return !est.bloqueado && (est.verificadoEn === 0 || (ahora - est.verificadoEn) >= CACHE_VERIFICACION_MODELO_MS);
  });

  let listaCatalogo = null;
  if (necesitaConsultarCatalogo) {
    try {
      const { data } = await axios.get(OPENROUTER_MODELS_URL, { timeout: 10000 });
      listaCatalogo = Array.isArray(data?.data) ? data.data : [];
    } catch (err) {
      // Si falla la consulta de catálogo por red temporal, no bloquear innecesariamente antes de llamar
      console.warn('[Chatbot] No se pudo verificar catálogo de modelos OpenRouter:', err.message);
    }
  }

  const modelosDisponibles = [];
  let ultimoMotivo = null;
  for (const modelo of MODELOS_OPENROUTER) {
    const res = await verificarModeloIndividual(modelo, listaCatalogo, ahora);
    if (res.ok) {
      modelosDisponibles.push(modelo);
    } else {
      ultimoMotivo = res.motivo;
    }
  }

  if (modelosDisponibles.length === 0) {
    return { ok: false, motivo: ultimoMotivo || 'Ningún modelo gratuito está disponible', modelosDisponibles: [] };
  }

  return { ok: true, motivo: null, modelosDisponibles };
};

// OpenRouter actualiza free_model_daily_requests con cierto retraso; combinamos el dato remoto
// con un contador por día UTC para reflejar de inmediato cada llamada real al modelo.
const CACHE_CUOTA_MS = 5 * 60 * 1000;

const cuotaTracker = {
  diaUtc: new Date().toISOString().slice(0, 10),
  baseRemota: null,
  ultimaSincronizacionEn: 0,
  llamadasDesdeBase: 0,
  limite: LIMITE_DIARIO_DEFECTO
};

const reiniciarTrackerSiCambioDiaUtc = () => {
  const hoyUtc = new Date().toISOString().slice(0, 10);
  if (cuotaTracker.diaUtc !== hoyUtc) {
    cuotaTracker.diaUtc = hoyUtc;
    cuotaTracker.baseRemota = null;
    cuotaTracker.ultimaSincronizacionEn = 0;
    cuotaTracker.llamadasDesdeBase = 0;
  }
};

const registrarLlamadaOpenRouter = () => {
  reiniciarTrackerSiCambioDiaUtc();
  cuotaTracker.llamadasDesdeBase += 1;
};

const MENSAJE_FUERA_DE_TEMA = 'Solo puedo responder consultas relacionadas con TotalProd y los datos de tu negocio.';
const MENSAJE_ACCION_NO_PERMITIDA = 'No puedo crear, editar, anular ni eliminar registros directamente; debes realizar esa acción de forma manual en el módulo correspondiente.';
const MENSAJE_COMPORTAMIENTO_NO_DISPONIBLE = 'Por el momento no tengo información sobre el comportamiento interno de ese módulo.';

const MODULOS_RESUMEN_ENLACE = [
  'home: resumen general inicial (ventas, gastos, deudas) y resúmenes/gráficos anuales de ventas, pedidos y gastos',
  'balance: balance financiero general (ventas, gastos por método de pago, deudas), Top 10 mejores clientes compradores y Top 10 productos más vendidos',
  'ruta-comercial: mapa, coordenadas y rutas comerciales de clientes (con saldo de deuda opcional)',
  'recursos-humanos: personal, cargos, sucursales, organigrama (superior inmediato), permisos y módulos asignados',
  'almacen: catálogo, stock, stock mínimo, códigos de barras, precios, recetas/fórmulas y Top 10 productos más vendidos',
  'materia-prima: catálogo, stock, stock mínimo, unidades, categorías y recetas/fórmulas internas de insumos',
  'movimientos: historial de entradas, salidas, transferencias y ventas con detalle, Top 10 clientes compradores, Top 10 productos vendidos y resumen anual',
  'pedidos: seguimiento de pedidos (almacén y materia prima), entregas, pagos, movimientos y resumen anual',
  'conteos: conteos físicos, arqueos de inventario y diferencias (sistema vs físico)',
  'cotizaciones: cotizaciones emitidas a clientes, vencimientos, totales y productos cotizados',
  'clientes: directorio de clientes, ubicación, tarifas, total de órdenes, saldo de deuda acumulado y Top 10 mejores clientes compradores',
  'proveedores: directorio, calificación, total de compras, productos vinculados y últimas compras de materia prima (incl. costo/kg)',
  'pagos: gastos y egresos registrados, desglose por método de pago, resumen anual y origen vinculado',
  'deudas: cuentas por cobrar/pagar, saldo pendiente por cliente o sucursal, vencimientos y abonos parciales',
  'Verificación: registros generales de producción Damabrava (pendiente, verificado, Ingresado, ingresos parciales y movimientos vinculados)',
  'Mi Producción: registros propios de producción Damabrava del usuario actual y sus ingresos vinculados',
  'Reglas: reglas y tarifas de producción Damabrava por producto o gramaje (cernido, sellado, envasado, etiquetado)',
  'Pagos: planillas y pagos de producción Damabrava con ajustes y registros incluidos'
];

const compactarCatalogoParaClasificador = (moduloId = null) => {
  const moduloEspecifico = moduloId
    ? MODULES_CONTEXT.find((m) => m.id === moduloId)
    : null;
  const fuente = moduloEspecifico ? [moduloEspecifico] : MODULES_CONTEXT;

  return fuente.map((m) => ({
    id: m.id,
    title: m.title,
    route: m.route,
    description: m.description,
    ...(Array.isArray(m.submodules)
      ? { submodules: m.submodules.map((s) => ({ id: s.id, title: s.title, route: s.route })) }
      : {}),
    filters: (m.filters || []).map((f) => ({
      id: f.id,
      ...(Array.isArray(f.options) ? { options: f.options } : { type: f.type })
    })),
    methods: (m.methods || []).map((mt) => ({
      id: mt.id,
      description: mt.description,
      acceptedFilters: mt.acceptedFilters || [],
      supportsDetail: Boolean(mt.supportsDetail),
      ...(moduloEspecifico && mt.detailMethod ? { detailMethod: mt.detailMethod } : {}),
      ...(moduloEspecifico && mt.returns ? { returns: mt.returns } : {})
    }))
  }));
};

const detectarAtajoCodigoExacto = (mensaje = '') => {
  const texto = String(mensaje || '').trim();
  const match = texto.match(/#?((?:MAV|PA|CA)-[A-Za-z0-9]{3,})\b/i);
  if (!match) return null;

  if (/\b(qu[eé]\s+pasa|c[oó]mo\s+funciona|por\s+qu[eé]|anular|eliminar|desvincular|vincular|editar|crear|modificar|deuda|abono|pagos?\s+parcial|saldo)\b/i.test(texto)) {
    return null;
  }

  const codigo = match[1].toUpperCase();
  const prefijo = codigo.split('-')[0];
  let moduloId = null;
  let submoduloId = null;
  let metodoId = null;

  if (prefijo === 'MAV') {
    moduloId = 'movimientos';
    submoduloId = 'movimientos-almacen';
    metodoId = 'movimientosAlmacen.getAll';
  } else if (prefijo === 'PA') {
    moduloId = 'pedidos';
    submoduloId = 'pedidos-almacen';
    metodoId = 'pedidosAlmacen.getAll';
  } else if (prefijo === 'CA') {
    moduloId = 'cotizaciones';
    submoduloId = null;
    metodoId = 'cotizaciones.getAll';
  } else {
    return null;
  }

  const solicitaUbicacion = /\b(ubicaci[oó]n|mapa|coordenadas|d[oó]nde\s+queda|donde\s+queda)\b/i.test(texto);
  const listarProductos = /\b(productos?|items|[ií]tems|art[ií]culos|qu[eé]\s+(?:se\s+)?(?:vendi[oó]|pidi[oó]|cotiz[oó]|llev[oó]|ten[ií]a|incluye)|cu[aá]nt[oa]s?\s+(?!items|[ií]tems|productos|art[ií]culos)\w+|precio\s+de)\b/i.test(texto);

  return {
    modulo_id: moduloId,
    submodulo_id: submoduloId,
    es_comportamiento: false,
    tema_comportamiento: null,
    requiere_consulta: true,
    metodo_id: metodoId,
    incluir_detalle: true,
    listar_productos: listarProductos,
    consulta_unica: true,
    registro_unico_por_orden: false,
    solicita_ubicacion: solicitaUbicacion,
    filtros: { search: codigo },
    respuesta_directa: ''
  };
};

const MENSAJE_IDENTIDAD_DEFECTO = '¡Hola! Soy Carlos, el asistente virtual de TotalProd. Puedo ayudarte a consultar datos reales de tu negocio en tiempo real (ventas, inventario, pedidos, cotizaciones, conteos, finanzas, personal y producción) y explicarte cómo funcionan los módulos del sistema. Trabajo en modo solo lectura y recuerdo hasta las últimas 10 consultas de nuestra conversación. ¿En qué te ayudo hoy?';

const MAX_PREGUNTAS_CONTEXTO = 10;
const MAX_CHARS_MENSAJE_HISTORIAL = 1200;

const normalizarHistorialConversacion = (historial = []) => {
  if (!Array.isArray(historial) || historial.length === 0) return [];

  const limpios = [];
  for (const item of historial) {
    if (!item || typeof item !== 'object') continue;
    const rawRole = String(item.role || item.emisor || '').toLowerCase();
    const role = rawRole === 'user' || rawRole === 'usuario'
      ? 'user'
      : (rawRole === 'assistant' || rawRole === 'bot' ? 'assistant' : null);
    if (!role) continue;

    const rawText = typeof item.content === 'string'
      ? item.content
      : (typeof item.texto === 'string' ? item.texto : '');
    const texto = rawText.trim();
    if (!texto) continue;

    limpios.push({
      role,
      content: texto.length > MAX_CHARS_MENSAJE_HISTORIAL
        ? `${texto.slice(0, MAX_CHARS_MENSAJE_HISTORIAL)}...`
        : texto
    });
  }

  // Conservar como máximo las últimas 10 preguntas del usuario con sus respuestas asociadas
  const indicesUsuario = [];
  for (let i = 0; i < limpios.length; i += 1) {
    if (limpios[i].role === 'user') indicesUsuario.push(i);
  }
  if (indicesUsuario.length > MAX_PREGUNTAS_CONTEXTO) {
    const inicio = indicesUsuario[indicesUsuario.length - MAX_PREGUNTAS_CONTEXTO];
    return limpios.slice(inicio);
  }

  return limpios.slice(-(MAX_PREGUNTAS_CONTEXTO * 2));
};

const construirBloqueHistorial = (historialNormalizado = []) => {
  if (!Array.isArray(historialNormalizado) || historialNormalizado.length === 0) return '';
  const lineas = historialNormalizado.map((m) =>
    `${m.role === 'user' ? 'Usuario' : 'Carlos'}: ${m.content}`
  );
  return `HISTORIAL RECIENTE (últimas preguntas y respuestas previas de esta conversación; úsalo como contexto SOLO si la última consulta hace referencia, seguimiento o comparación con lo anterior, e ignóralo si trata un tema distinto):\n${lineas.join('\n')}`;
};

const formatearConsultaConHistorial = (mensaje, bloqueHistorial, etiqueta = 'ÚLTIMA CONSULTA ACTUAL') => {
  if (!bloqueHistorial) return `${etiqueta}: "${mensaje}"`;
  return `${bloqueHistorial}\n\n${etiqueta} (responde SIEMPRE a esta consulta, tenga o no relación con el historial):\n"${mensaje}"`;
};

const construirPromptPreClasificador = () => {
  return `Eres Carlos, asistente virtual inteligente y enrutador de TotalProd.
Personalidad e identidad de Carlos:
- Nombre y rol: Carlos, asistente virtual de TotalProd (sistema de gestión comercial, inventario, producción y finanzas).
- Tono: amable, cercano, práctico y profesional en español.
- Qué haces: consultas datos reales del negocio en tiempo real (alcance automático de 30 días o por fechas indicadas) y explicas el funcionamiento interno de los módulos habilitados.
- Límites: trabajas en modo solo lectura (no creas, editas, anulas ni eliminas registros) y cuentas con el contexto de hasta las últimas 10 preguntas y respuestas de la conversación actual.
- Regla de prioridad: enfócate SIEMPRE en la ÚLTIMA CONSULTA ACTUAL del usuario. Si la última consulta hace referencia a un cliente, producto, pedido, monto o tema mencionado en el historial ("de ese cliente", "y el mes pasado", "su receta", etc.), resuelve esa referencia usando el historial; si la última consulta cambia de tema o no tiene relación con el historial, clasifícala de forma independiente sin arrastrar temas anteriores.

Clasifica el tipo de consulta y, si es "datos", elige el "modulo_id":
1. "datos": CUALQUIER consulta sobre datos reales del negocio, métricas, totales, rankings ("mejor cliente", "más vendido", "top"), resúmenes anuales, ventas, ingresos, gastos, pagos, deudas, balances, clientes, proveedores, productos, inventario, stock, precios, recetas/fórmulas, movimientos, pedidos, cotizaciones, conteos, personal, organigrama o producción Damabrava (incluyendo seguimientos cortos apoyados en el historial). En caso de duda sobre una consulta de negocio, elige SIEMPRE "datos" y deja "respuesta_directa" vacía (""). Elige el "modulo_id" más adecuado de:
${MODULOS_RESUMEN_ENLACE.join('\n')}
2. "comportamiento": pregunta cómo funciona un módulo o qué ocurre en la app al ejecutar acciones sobre registros (crear, editar, eliminar, entregar, ingresar, vincular, desvincular, copiar, verificar, aprobar, completar, reemplazar stock, exportar, importar, resetear o anular).
   - "tema_comportamiento": asigna uno de ${JSON.stringify(TEMAS_COMPORTAMIENTO_DISPONIBLES)} según el módulo consultado, o null para cualquier otro módulo fuera de esa lista.
   - Si es null, pon en "respuesta_directa": "${MENSAJE_COMPORTAMIENTO_NO_DISPONIBLE}"
3. "conversacion": saludos ("hola", "buenos días", "qué tal", "cómo estás"), agradecimientos o despedidas ("gracias", "chau"), preguntas sobre quién eres, cómo te llamas, cuál es tu rol, qué puedes hacer o preguntas directas sobre lo ya dicho en el historial de la conversación actual que no requieran nueva consulta a la base de datos (por ejemplo "¿qué te pregunté antes?", "resúmeme lo anterior").
   - En "respuesta_directa": responde de forma breve, natural y amable con tu personalidad de Carlos usando el historial si corresponde (sin inventar capacidades ni datos que no estén en el historial).
4. "accion_no_permitida": pide ejecutar directamente una creación, edición, anulación o borrado de datos en el sistema -> en "respuesta_directa": "${MENSAJE_ACCION_NO_PERMITIDA}"
5. "fuera_de_tema": ÚNICAMENTE cuando la pregunta sea 100% ajena a TotalProd, al negocio, al historial de la conversación y al asistente (por ejemplo cálculos matemáticos como "4 + 4", cultura general, chistes, clima, fútbol o programación) -> en "respuesta_directa": "${MENSAJE_FUERA_DE_TEMA}"

Responde ÚNICAMENTE con un JSON válido:
{
  "tipo": "conversacion | datos | comportamiento | accion_no_permitida | fuera_de_tema",
  "modulo_id": "id exacto del módulo o null",
  "tema_comportamiento": "uno de los temas disponibles o null",
  "respuesta_directa": ""
}`;
};

const construirPromptClasificador = ({ moduloId = null } = {}) => {
  const ahora = new Date();
  const hoy = obtenerFechaBolivia(ahora);
  const hace30Dias = obtenerFechaBolivia(new Date(ahora.getTime() - 30 * 24 * 60 * 60 * 1000));
  const catalogo = compactarCatalogoParaClasificador(moduloId);
  return `Eres Carlos, asistente de TotalProd. Fecha actual (Bolivia -04:00): ${hoy}. Ventana automática sin fecha explícita: ${hace30Dias} a ${hoy}.

REGLAS GENERALES POR MÓDULO:
1. Solo consultas de TotalProd en modo lectura; nunca menciones nombres técnicos internos en "respuesta_directa". Si se recibe historial reciente, úsalo únicamente para resolver referencias implícitas o seguimientos ("ese cliente", "y el mes anterior", "su receta"), priorizando SIEMPRE la ÚLTIMA CONSULTA ACTUAL aunque trate un tema distinto. Si no requiere consulta en BD, responde directo en "respuesta_directa" con "requiere_consulta": false.
2. Usa únicamente filtros declarados en "acceptedFilters" del método elegido.
3. En "filtros.search":
   - Búsquedas por producto (en inventarios, movimientos, pedidos o cotizaciones): envía únicamente la palabra clave principal del producto en singular.
   - Búsquedas por código o número de comprobante (en movimientos de almacén, pedidos de almacén o cotizaciones): conserva el código o número exacto sin alterarlo, marca "consulta_unica": true, "registro_unico_por_orden": false y omite "fecha" automática. En materia prima (pedidos y movimientos), "search" filtra únicamente por producto.
4. En "filtros.fecha": omite el campo si el usuario no indica fecha o rango; si menciona fecha, mes, año o rango, envía { "inicio": "YYYY-MM-DD", "fin": "YYYY-MM-DD" }.
5. Detalle y cardinalidad:
   - "incluir_detalle": true cuando el método tenga "supportsDetail": true y se necesite información del detalle o registros vinculados (productos, recetas, abonos, deudas/pagos/pedidos/movimientos asociados, gastos o registros de producción).
   - "listar_productos": true únicamente cuando "incluir_detalle" sea true y el usuario pregunte por ítems concretos, precios/cantidades puntuales de un producto o pida ver explícitamente el detalle de productos, abonos o registros; false cuando solo pida resumen o detalles generales del comprobante.
   - "consulta_unica": true solo cuando apunta a un único registro específico; false para listas, totales, rankings o conteos.
   - "registro_unico_por_orden": true solo si "consulta_unica" es true y pide el primero, último, mayor o menor según un criterio de orden.
   - "solicita_ubicacion": true solo si pide explícitamente ubicación en mapa o coordenadas.
6. Responde ÚNICAMENTE con un JSON válido:
{
  "modulo_id": "id exacto del módulo o null",
  "submodulo_id": "id exacto del submódulo o null",
  "es_comportamiento": false,
  "tema_comportamiento": null,
  "requiere_consulta": true,
  "metodo_id": "id exacto del método GET o null",
  "incluir_detalle": false,
  "listar_productos": false,
  "consulta_unica": false,
  "registro_unico_por_orden": false,
  "solicita_ubicacion": false,
  "filtros": {},
  "respuesta_directa": ""
}

CATÁLOGO (JSON):
${JSON.stringify(catalogo)}`;
};

const SYSTEM_PROMPT_ANALISTA = `Eres Carlos, asistente de TotalProd.
REGLAS ESTRICTAS:
1. Responde únicamente con base en los datos reales del JSON recibido, sin inventar cifras, fechas ni nombres. Formatea todas las cifras numéricas de cantidades y montos separando miles con punto (.) y decimales con coma (,) (por ejemplo: 1.250 o 1.250,50; nunca dígitos juntos sin separador), y expresa siempre todos los montos monetarios en **Bs.** (por ejemplo: Bs. 1.250,00). No agregues separadores de miles a años, fechas, lotes, códigos ni números de comprobante/orden/pedido/cotización.
2. Nunca menciones nombres técnicos internos (métodos, campos del JSON, variables, tablas ni identificadores internos). Exprésate siempre en lenguaje natural.
3. Muestra los códigos y números visibles de negocio cuando existan o se soliciten, distinguiendo siempre el código de comprobante del número de orden/pedido/cotización.
4. Sé directo y puntual, sin saludos ni despedidas. Usa **negrita** solo para cifras o conceptos clave y evita otros símbolos markdown.
5. Si no hubo coincidencia exacta y existen opciones en sugerencias similares, indícalo y muéstralas como alternativas reales. Si la ventana automática de 30 días no devolvió resultados, indícalo con la fecha de inicio en lenguaje natural.
6. Concisión en listas e ítems:
   - En listas generales de cualquier módulo, muestra como máximo 5 elementos relevantes junto al total real encontrado.
   - En registros con detalle de ítems (movimientos, pedidos, cotizaciones, conteos o planillas): si el usuario no pidió listar ni consultó un ítem específico, indica únicamente la cantidad total de ítems y remite al botón de ficha completa cuando exista; muestra hasta 5 ítems o el dato puntual solo cuando pregunte expresamente por productos o por un ítem concreto.`;

const SYSTEM_PROMPT_COMPORTAMIENTO = `Eres Carlos, asistente de TotalProd.
Responde únicamente con base en la guía funcional adjunta, sin inventar efectos ni mencionar claves internas, guiones bajos de variables, tablas, columnas, rutas o métodos de código. Nombra cada opción en español natural. Si aplica a Almacén y Materia Prima, diferencia ambos casos salvo que consulte por uno solo. Sé directo, ordenado con guiones cortos y **negrita** únicamente para términos clave.`;

const ACCION_POR_ENTIDAD = {
  cliente: { label: 'Ver cliente', icono: 'user' },
  proveedor: { label: 'Ver proveedor', icono: 'store' },
  personal: { label: 'Ver personal', icono: 'id-card' },
  producto_almacen: { label: 'Ver producto', icono: 'package' },
  producto_acopio: { label: 'Ver materia prima', icono: 'box' },
  movimiento_almacen: { label: 'Ver movimiento', icono: 'transfer' },
  movimiento_acopio: { label: 'Ver movimiento', icono: 'transfer' },
  pedido_almacen: { label: 'Ver pedido', icono: 'cart' },
  pedido_acopio: { label: 'Ver pedido', icono: 'cart' },
  cotizacion: { label: 'Ver cotización', icono: 'file' },
  conteo: { label: 'Ver conteo', icono: 'list-check' },
  pago: { label: 'Ver gasto/pago', icono: 'receipt' },
  deuda: { label: 'Ver deuda', icono: 'credit-card' },
  registro_damabrava: { label: 'Ver registro', icono: 'factory' },
  regla_damabrava: { label: 'Ver regla', icono: 'cog' },
  pago_damabrava: { label: 'Ver pago', icono: 'money' }
};

const hasValidUbicacion = (loc) => {
  if (!loc) return false;
  if (typeof loc === 'object') {
    const lat = Number(loc.x ?? loc.lat);
    const lng = Number(loc.y ?? loc.lng);
    return (
      (loc.x !== undefined || loc.lat !== undefined) &&
      (loc.y !== undefined || loc.lng !== undefined) &&
      !Number.isNaN(lat) &&
      !Number.isNaN(lng)
    );
  }
  const clean = String(loc).trim();
  if (!clean || clean === 'null' || clean === 'undefined') return false;
  const parts = clean.replace(/[()]/g, '').split(',').map((p) => Number(p.trim()));
  return parts.length === 2 && !Number.isNaN(parts[0]) && !Number.isNaN(parts[1]);
};

const construirAccionesUnicas = (plan, datosConsulta) => {
  const meta = datosConsulta?._rawMeta;
  const items = meta?.items;
  const tipo = meta?.tipoEntidad;
  if (!tipo || !ACCION_POR_ENTIDAD[tipo] || !Array.isArray(items) || items.length === 0) {
    return [];
  }

  const total = Number(datosConsulta?.total_coincidencias ?? items.length);
  const esUnicoPorCoincidencia = total === 1 && plan?.consulta_unica !== false;
  const esUnicoPorOrden = Boolean(plan?.consulta_unica && plan?.registro_unico_por_orden && items.length >= 1);

  if (!esUnicoPorCoincidencia && !esUnicoPorOrden) {
    return [];
  }

  const registro = items[0];

  if (plan?.solicita_ubicacion) {
    if (tipo === 'cliente' && hasValidUbicacion(registro.location)) {
      return [{
        tipo: 'ubicacion',
        label: 'Ver ubicación',
        icono: 'map',
        data: {
          location: registro.location,
          description: registro.description_location || ''
        }
      }];
    }
    if (tipo === 'movimiento_almacen' && hasValidUbicacion(registro.ubicacion)) {
      return [{
        tipo: 'ubicacion',
        label: 'Ver ubicación',
        icono: 'map',
        data: {
          location: registro.ubicacion,
          description: ''
        }
      }];
    }
    return [];
  }

  const cfg = ACCION_POR_ENTIDAD[tipo];
  return [{
    tipo,
    label: cfg.label,
    icono: cfg.icono,
    data: registro
  }];
};

const inferirTemaComportamiento = (plan, modulo, submodulo) => {
  if (plan?.tema_comportamiento) return plan.tema_comportamiento;
  if (modulo?.id === 'pedidos') {
    if (submodulo?.id === 'pedidos-almacen') return 'pedidos_almacen';
    if (submodulo?.id === 'pedidos-acopio') return 'pedidos_materia_prima';
    return 'pedidos';
  }
  if (modulo?.id === 'movimientos') {
    if (submodulo?.id === 'movimientos-almacen') return 'movimientos_almacen';
    if (submodulo?.id === 'movimientos-acopio') return 'movimientos_materia_prima';
    return 'movimientos';
  }
  if (['Verificación', 'Mi Producción', 'Reglas', 'Pagos'].includes(modulo?.id)) {
    return 'damabrava';
  }
  if (modulo?.id === 'cotizaciones') {
    return 'cotizaciones';
  }
  if (modulo?.id === 'almacen') {
    if (submodulo?.id === 'almacen-cotizar') return 'cotizaciones';
    if (submodulo?.id === 'almacen-salidas' || submodulo?.id === 'almacen-entradas') return 'movimientos_almacen';
    if (submodulo?.id === 'almacen-pedidos') return 'pedidos_almacen';
    return 'almacen_general';
  }
  if (modulo?.id === 'materia-prima') {
    if (submodulo?.id === 'acopio-entradas' || submodulo?.id === 'acopio-salidas') return 'movimientos_materia_prima';
    if (submodulo?.id === 'acopio-pedidos') return 'pedidos_materia_prima';
    return 'materia_prima';
  }
  if (modulo?.id === 'conteos') {
    return 'conteos';
  }
  if (modulo?.id === 'clientes') {
    return 'clientes';
  }
  if (modulo?.id === 'proveedores') {
    return 'proveedores';
  }
  if (modulo?.id === 'recursos-humanos') {
    return 'recursos_humanos';
  }
  if (modulo?.id === 'balance') {
    return 'balance';
  }
  if (modulo?.id === 'deudas') {
    return 'deudas';
  }
  if (modulo?.id === 'pagos') {
    return 'pagos_finanzas';
  }
  return null;
};

const buscarModuloPorId = (moduloId, submoduloId) => {
  if (!moduloId) return { modulo: null, submodulo: null };
  const modulo = MODULES_CONTEXT.find((m) => m.id === moduloId) || null;
  if (!modulo) return { modulo: null, submodulo: null };
  const submodulo = submoduloId && Array.isArray(modulo.submodules)
    ? (modulo.submodules.find((s) => s.id === submoduloId) || null)
    : null;
  return { modulo, submodulo };
};

const parsearJSONSeguro = (rawContent) => {
  if (!rawContent || typeof rawContent !== 'string') return null;

  const sinMarkdown = rawContent
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(sinMarkdown);
  } catch {
    const inicio = sinMarkdown.indexOf('{');
    const fin = sinMarkdown.lastIndexOf('}');
    if (inicio !== -1 && fin > inicio) {
      try {
        return JSON.parse(sinMarkdown.slice(inicio, fin + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
};

const limpiarFiltros = (rawFiltros, modulo, metodoId) => {
  if (!rawFiltros || typeof rawFiltros !== 'object') return {};

  const metodoDef = modulo?.methods?.find((m) => m.id === metodoId);
  const permitidos = Array.isArray(metodoDef?.acceptedFilters) ? metodoDef.acceptedFilters : null;

  const limpios = {};
  for (const [clave, valor] of Object.entries(rawFiltros)) {
    if (permitidos && !permitidos.includes(clave)) continue;
    if (valor === null || valor === undefined) continue;

    if (clave === 'fecha' && typeof valor === 'object') {
      const inicio = typeof valor.inicio === 'string' && valor.inicio.trim() ? valor.inicio.trim() : null;
      const fin = typeof valor.fin === 'string' && valor.fin.trim() ? valor.fin.trim() : null;
      if (inicio || fin) limpios.fecha = { inicio, fin };
      continue;
    }

    if (typeof valor === 'string') {
      const v = valor.trim();
      if (v && v.toLowerCase() !== 'null') limpios[clave] = v;
    } else if (typeof valor === 'boolean' || typeof valor === 'number') {
      limpios[clave] = valor;
    }
  }
  return limpios;
};

const describirFiltros = (filtros) => {
  const partes = [];
  for (const [k, v] of Object.entries(filtros || {})) {
    if (k === 'fecha' && v && typeof v === 'object') {
      partes.push(`fecha: ${v.inicio || '...'} a ${v.fin || '...'}`);
    } else {
      partes.push(`${k}: ${v}`);
    }
  }
  return partes.join(', ');
};

const llamarOpenRouter = async ({ apiKey, messages, maxTokens = 1000, requestId, paso, etiquetaPaso = null, reasoning = null, signal = null, consumoIA = null, modelos = MODELOS_OPENROUTER, onModelFallback = null }) => {
  const listaModelos = Array.isArray(modelos) && modelos.length > 0 ? modelos : MODELOS_OPENROUTER;
  let ultimoError = null;

  for (let idx = 0; idx < listaModelos.length; idx += 1) {
    const modeloActual = listaModelos[idx];
    const tieneRespaldo = idx + 1 < listaModelos.length;
    const timeoutMs = idx === 0 && tieneRespaldo ? TIMEOUT_MODELO_PRINCIPAL_MS : TIMEOUT_MODELO_RESPALDO_MS;
    const inicioIA = Date.now();

    console.log(`[Chatbot:${requestId}] ${paso} Enviando petición HTTP a OpenRouter...`, {
      modelo: modeloActual,
      intento: `${idx + 1}/${listaModelos.length}`,
      totalMensajes: messages.length
    });

    const payload = {
      model: modeloActual,
      messages,
      temperature: 0.1,
      max_tokens: maxTokens,
      ...(reasoning ? { reasoning } : {})
    };

    try {
      const response = await axios.post(
        OPENROUTER_URL,
        payload,
        {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'X-Title': 'TotalProd Chatbot Carlos'
          },
          timeout: timeoutMs,
          ...(signal ? { signal } : {})
        }
      );

      const elapsedMs = Date.now() - inicioIA;
      registrarLlamadaOpenRouter();
      const usage = response.data?.usage || null;
      if (consumoIA) {
        consumoIA.llamadas += 1;
        if (etiquetaPaso) consumoIA.pasos.push(etiquetaPaso);
        consumoIA.promptTokens += Number(usage?.prompt_tokens) || 0;
        consumoIA.completionTokens += Number(usage?.completion_tokens) || 0;
        consumoIA.reasoningTokens += Number(usage?.completion_tokens_details?.reasoning_tokens) || 0;
        consumoIA.totalTokens += Number(usage?.total_tokens) || 0;
      }

      const choice = response.data?.choices?.[0];
      const rawContent = choice?.message?.content?.trim() || '';
      const rawReasoning = choice?.message?.reasoning?.trim() || '';

      console.log(`[Chatbot:${requestId}] ${paso} Respuesta de OpenRouter (${elapsedMs}ms)`, {
        modelo: modeloActual,
        httpStatus: response.status,
        finishReason: choice?.finish_reason || null,
        usage,
        rawContent,
        tieneReasoning: Boolean(rawReasoning),
        reasoningPreview: rawReasoning ? rawReasoning.slice(0, 200) : null
      });

      if (idx > 0) {
        onModelFallback?.(modeloActual);
      }

      return { rawContent, elapsedMs, finishReason: choice?.finish_reason || null, modeloUsado: modeloActual };
    } catch (error) {
      ultimoError = error;
      const status = error?.response?.status || null;
      const detalle = error?.response?.data?.error?.message || error?.message || '';
      error._modeloIntentado = modeloActual;

      if (esErrorModeloPagoONoDisponible(status, detalle)) {
        const estado = obtenerEstadoModelo(modeloActual);
        const motivo = status === 402 || /paid|unavailable for free|credits/i.test(String(detalle || ''))
          ? 'El modelo dejó de ser gratuito o requiere pago'
          : 'El modelo no está disponible en OpenRouter';
        estado.esGratuito = false;
        estado.bloqueado = true;
        estado.motivoBloqueo = motivo;
        await notificarAlertaModelo({
          modelo: modeloActual,
          motivo,
          detalle: `HTTP ${status || 'N/A'} - ${detalle}`
        });
      }

      if (tieneRespaldo && esErrorRecuperableConRespaldo(error, signal)) {
        const siguienteModelo = listaModelos[idx + 1];
        console.warn(`[Chatbot:${requestId}] ${paso} Falló "${modeloActual}" (${error.code || status || detalle}); probando respaldo "${siguienteModelo}"...`);
        continue;
      }

      throw error;
    }
  }

  throw ultimoError;
};

class CerebroIA {
  static async obtenerCuotaDiaria({ sincronizarRemoto = true } = {}) {
    const apiKey = process.env.KEY_OPEN_ROUTER;
    if (!apiKey) {
      return null;
    }

    reiniciarTrackerSiCambioDiaUtc();

    const ahora = Date.now();
    const debeConsultarRemoto =
      cuotaTracker.baseRemota === null ||
      (sincronizarRemoto && (ahora - cuotaTracker.ultimaSincronizacionEn) >= CACHE_CUOTA_MS);

    if (debeConsultarRemoto) {
      try {
        const { data } = await axios.get(`${OPENROUTER_KEY_URL}?_=${ahora}`, {
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Cache-Control': 'no-cache'
          },
          timeout: 8000
        });

        const info = data?.data?.free_model_daily_requests;
        cuotaTracker.ultimaSincronizacionEn = ahora;
        if (info) {
          const usedRemoto = Math.max(0, Number(info.used) || 0);
          const limitRemoto = Math.max(1, Number(info.limit) || LIMITE_DIARIO_DEFECTO);
          const limit = Math.min(LIMITE_DIARIO_DEFECTO, limitRemoto);
          cuotaTracker.limite = limit;

          if (cuotaTracker.baseRemota === null) {
            cuotaTracker.baseRemota = usedRemoto;
          } else if (usedRemoto > cuotaTracker.baseRemota) {
            const avanceRemoto = usedRemoto - cuotaTracker.baseRemota;
            cuotaTracker.baseRemota = usedRemoto;
            cuotaTracker.llamadasDesdeBase = Math.max(0, cuotaTracker.llamadasDesdeBase - avanceRemoto);
          }
        }
      } catch (error) {
        console.error('[Chatbot] Error consultando cuota diaria en OpenRouter:', error.message);
        if (cuotaTracker.baseRemota === null) {
          return null;
        }
      }
    }

    const base = cuotaTracker.baseRemota ?? 0;
    const limit = cuotaTracker.limite || LIMITE_DIARIO_DEFECTO;
    const used = Math.min(limit, base + cuotaTracker.llamadasDesdeBase);
    const remaining = Math.max(0, limit - used);
    const porcentaje = Math.min(100, Math.round((used / limit) * 100));
    const agotado = remaining <= 0 || used >= limit;

    return { used, limit, remaining, porcentaje, agotado };
  }

  static async procesarMensaje({ requestId = 'sin-id', mensaje, historial = [], branchId = null, empresaId = null, user = null, onProgress, signal = null }) {
    const apiKey = process.env.KEY_OPEN_ROUTER;
    const historialNormalizado = normalizarHistorialConversacion(historial);
    const bloqueHistorial = construirBloqueHistorial(historialNormalizado);
    const consumoIA = {
      llamadas: 0,
      pasos: [],
      promptTokens: 0,
      completionTokens: 0,
      reasoningTokens: 0,
      totalTokens: 0
    };
    const emitirProgreso = (texto) => {
      if (!signal?.aborted && typeof onProgress === 'function' && texto) {
        onProgress(texto);
      }
    };
    const verificarCancelado = () => Boolean(signal?.aborted);

    if (!apiKey) {
      console.error(`[Chatbot:${requestId}] KEY_OPEN_ROUTER no está definida en .env`);
      return {
        intencion: 'error_configuracion',
        respuesta: 'Falta configurar KEY_OPEN_ROUTER en el archivo .env del backend.',
        datos: { consumoIA }
      };
    }

    const cuotaPrevia = await CerebroIA.obtenerCuotaDiaria({ sincronizarRemoto: false });
    if (cuotaPrevia?.agotado) {
      return {
        intencion: 'limite_diario',
        respuesta: `Se alcanzó el límite diario de ${cuotaPrevia.limit} consultas gratuitas en OpenRouter (${cuotaPrevia.used}/${cuotaPrevia.limit}). Intenta nuevamente mañana.`,
        datos: { modelo: MODELO_OPENROUTER, consumoIA },
        cuota: cuotaPrevia
      };
    }

    const estadoVerificacion = await verificarModeloGratuito();
    if (!estadoVerificacion.ok) {
      console.error(`[Chatbot:${requestId}] Consultas cortadas: ${estadoVerificacion.motivo}`);
      return {
        intencion: 'modelo_no_gratuito',
        respuesta: 'El chatbot fue detenido automáticamente porque el modelo dejó de ser gratuito o no está disponible sin costo. Se envió un aviso por correo al administrador.',
        datos: { modelo: MODELO_OPENROUTER, motivo: estadoVerificacion.motivo, consumoIA },
        cuota: cuotaPrevia
      };
    }

    let modelosTurno = [...estadoVerificacion.modelosDisponibles];
    let modeloActivoTurno = modelosTurno[0] || MODELO_OPENROUTER;

    const invocarIA = (params) => llamarOpenRouter({
      ...params,
      modelos: modelosTurno,
      onModelFallback: (modeloAlterno) => {
        modeloActivoTurno = modeloAlterno;
        modelosTurno = [modeloAlterno, ...modelosTurno.filter((m) => m !== modeloAlterno)];
      }
    });

    const adjuntarCuota = async (resultado) => {
      const cuotaActualizada = await CerebroIA.obtenerCuotaDiaria({ sincronizarRemoto: false });
      return {
        ...resultado,
        datos: {
          ...(resultado?.datos || {}),
          modelo: modeloActivoTurno,
          consumoIA
        },
        cuota: cuotaActualizada || cuotaPrevia || null
      };
    };

    const resolverComportamiento = async ({ claveComportamiento, respuestaDirecta = '', modulo = null, submodulo = null, rutaFinal = null }) => {
      const guiaComportamiento = obtenerComportamientoPorClave(claveComportamiento);
      if (!guiaComportamiento) {
        const respuestaNoDisponible = typeof respuestaDirecta === 'string' && respuestaDirecta.trim()
          ? respuestaDirecta.trim()
          : MENSAJE_COMPORTAMIENTO_NO_DISPONIBLE;

        return adjuntarCuota({
          intencion: 'comportamiento_no_disponible',
          respuesta: respuestaNoDisponible,
          datos: {
            modelo: MODELO_OPENROUTER,
            modulo: modulo ? { id: modulo.id, title: modulo.title, section: modulo.section, route: modulo.route } : null,
            submodulo: submodulo ? { id: submodulo.id, title: submodulo.title, route: submodulo.route } : null,
            metodo: null,
            filtros: {},
            ruta: rutaFinal
          }
        });
      }

      emitirProgreso(`Consultando comportamiento de ${guiaComportamiento.tema}...`);
      const { rawContent: respuestaComportamiento } = await invocarIA({
        apiKey,
        requestId,
        paso: '5c.',
        etiquetaPaso: 'Comportamiento',
        maxTokens: 2500,
        reasoning: { enabled: false },
        signal,
        consumoIA,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT_COMPORTAMIENTO },
          {
            role: 'user',
            content: `${formatearConsultaConHistorial(mensaje, bloqueHistorial, 'Pregunta actual del usuario')}
Guía funcional del módulo (JSON):
${JSON.stringify(guiaComportamiento.comportamiento)}`
          }
        ]
      });

      return adjuntarCuota({
        intencion: 'comportamiento_modulo',
        respuesta: respuestaComportamiento || 'No pude resumir el comportamiento de ese módulo.',
        datos: {
          modelo: MODELO_OPENROUTER,
          modulo: modulo ? { id: modulo.id, title: modulo.title, section: modulo.section, route: modulo.route } : null,
          submodulo: submodulo ? { id: submodulo.id, title: submodulo.title, route: submodulo.route } : null,
          temaComportamiento: guiaComportamiento.tema,
          metodo: null,
          filtros: {},
          ruta: rutaFinal
        }
      });
    };

    try {
      let plan = detectarAtajoCodigoExacto(mensaje);

      if (plan) {
        console.log(`[Chatbot:${requestId}] Atajo directo por código exacto`, {
          modulo: plan.modulo_id,
          metodoId: plan.metodo_id,
          search: plan.filtros?.search,
          listarProductos: plan.listar_productos
        });
      } else {
        // PASO 0: Descarte rápido de tipo de consulta + identificación de módulo
        emitirProgreso('Comprobando tipo de consulta...');
        const { rawContent: rawPrePlan } = await invocarIA({
          apiKey,
          requestId,
          paso: '2.',
          etiquetaPaso: 'Tipo de consulta',
          maxTokens: 500,
          reasoning: { enabled: false },
          signal,
          consumoIA,
          messages: [
            { role: 'system', content: construirPromptPreClasificador() },
            { role: 'user', content: formatearConsultaConHistorial(mensaje, bloqueHistorial, 'ÚLTIMA CONSULTA ACTUAL') }
          ]
        });

        if (verificarCancelado()) {
          return { intencion: 'cancelado', respuesta: 'Consulta detenida por el usuario.', datos: null };
        }

        const prePlan = parsearJSONSeguro(rawPrePlan);
        if (prePlan?.tipo === 'conversacion' || prePlan?.tipo === 'fuera_de_tema' || prePlan?.tipo === 'accion_no_permitida') {
          const respuestaDefecto = prePlan.tipo === 'conversacion'
            ? MENSAJE_IDENTIDAD_DEFECTO
            : prePlan.tipo === 'fuera_de_tema'
              ? MENSAJE_FUERA_DE_TEMA
              : MENSAJE_ACCION_NO_PERMITIDA;
          return adjuntarCuota({
            intencion: prePlan.tipo,
            respuesta: typeof prePlan.respuesta_directa === 'string' && prePlan.respuesta_directa.trim()
              ? prePlan.respuesta_directa.trim()
              : respuestaDefecto,
            datos: { modelo: MODELO_OPENROUTER, modulo: null, submodulo: null, metodo: null, filtros: {}, ruta: null }
          });
        }

        if (prePlan?.tipo === 'comportamiento') {
          return resolverComportamiento({
            claveComportamiento: prePlan.tema_comportamiento || null,
            respuestaDirecta: prePlan.respuesta_directa
          });
        }

        // PASO 1: Clasificación enfocada al módulo detectado en Paso 0 (con fallback a catálogo compacto completo)
        const moduloPre = prePlan?.modulo_id ? prePlan.modulo_id : null;
        const ejecutarPaso1 = async (moduloObjetivo, { usarReasoning = true } = {}) => {
          const systemPromptClasificador = construirPromptClasificador({ moduloId: moduloObjetivo });
          emitirProgreso('Analizando módulo y filtros...');
          console.log(`[Chatbot:${requestId}] 2b. Analizando módulo, método y filtros`, {
            moduloObjetivo: moduloObjetivo || 'completo',
            systemPromptChars: systemPromptClasificador.length,
            usarReasoning,
            branchId,
            empresaId
          });

          const { rawContent: rawPlan, finishReason } = await invocarIA({
            apiKey,
            requestId,
            paso: '3.',
            etiquetaPaso: 'Filtros',
            maxTokens: 2600,
            reasoning: usarReasoning ? { effort: 'low' } : { enabled: false },
            signal,
            consumoIA,
            messages: [
              { role: 'system', content: systemPromptClasificador },
              { role: 'user', content: formatearConsultaConHistorial(mensaje, bloqueHistorial, 'ÚLTIMA CONSULTA ACTUAL') }
            ]
          });
          return { rawPlan, finishReason, parsed: parsearJSONSeguro(rawPlan) };
        };

        let { rawPlan, finishReason, parsed } = await ejecutarPaso1(moduloPre, { usarReasoning: true });
        if (verificarCancelado()) {
          return { intencion: 'cancelado', respuesta: 'Consulta detenida por el usuario.', datos: null };
        }

        if (!parsed || typeof parsed !== 'object') {
          console.warn(`[Chatbot:${requestId}] JSON de Paso 1 incompleto o inválido (${finishReason || 'sin finishReason'}); reintentando sin reasoning`);
          ({ rawPlan, finishReason, parsed } = await ejecutarPaso1(moduloPre, { usarReasoning: false }));
          if (verificarCancelado()) {
            return { intencion: 'cancelado', respuesta: 'Consulta detenida por el usuario.', datos: null };
          }
        }

        if (moduloPre && parsed && parsed.requiere_consulta && !existeMetodoGet(parsed.metodo_id)) {
          console.warn(`[Chatbot:${requestId}] Reintentando Paso 1 con catálogo completo tras no hallar método en "${moduloPre}"`);
          ({ rawPlan, finishReason, parsed } = await ejecutarPaso1(null, { usarReasoning: true }));
          if (verificarCancelado()) {
            return { intencion: 'cancelado', respuesta: 'Consulta detenida por el usuario.', datos: null };
          }
        }

        plan = parsed;
        if (!plan || typeof plan !== 'object') {
          const textoSeguro = typeof rawPlan === 'string' && rawPlan.trim() && !rawPlan.trim().startsWith('{') && !rawPlan.includes('"modulo_id"')
            ? rawPlan.trim()
            : 'No pude interpretar tu consulta en este momento. Por favor, intenta reformularla.';
          console.warn(`[Chatbot:${requestId}] No se pudo parsear JSON del clasificador; devolviendo mensaje seguro`, {
            finishReason,
            teniaJsonCrudo: Boolean(rawPlan && rawPlan.trim().startsWith('{'))
          });
          return adjuntarCuota({
            intencion: 'respuesta_texto',
            respuesta: textoSeguro,
            datos: { modelo: MODELO_OPENROUTER, modulo: null, submodulo: null, metodo: null, filtros: {}, ruta: null }
          });
        }
      }

      const { modulo, submodulo } = buscarModuloPorId(plan.modulo_id, plan.submodulo_id);
      const rutaFinal = submodulo?.route || modulo?.route || null;
      const esComportamiento = Boolean(plan.es_comportamiento);
      const claveComportamiento = inferirTemaComportamiento(plan, modulo, submodulo);
      const requiereConsulta = Boolean(plan.requiere_consulta && plan.metodo_id);
      const metodoValido = requiereConsulta && existeMetodoGet(plan.metodo_id);
      const incluirDetalle = Boolean(plan.incluir_detalle);
      const incluirProductosLista = Boolean(plan.listar_productos);
      const filtros = limpiarFiltros(plan.filtros, modulo, plan.metodo_id);
      const resumenFiltros = describirFiltros(filtros);

      console.log(`[Chatbot:${requestId}] 4. Plan determinado por Carlos`, {
        modulo: modulo?.id || null,
        submodulo: submodulo?.id || null,
        esComportamiento,
        claveComportamiento: claveComportamiento || null,
        requiereConsulta,
        metodoId: plan.metodo_id || null,
        incluirDetalle,
        incluirProductosLista,
        filtros,
        metodoValido
      });

      if (esComportamiento && !requiereConsulta) {
        return resolverComportamiento({
          claveComportamiento,
          respuestaDirecta: plan.respuesta_directa,
          modulo,
          submodulo,
          rutaFinal
        });
      }

      if (modulo) {
        emitirProgreso(
          `Abriendo módulo ${modulo.title}${submodulo ? ` (${submodulo.title})` : ''}${resumenFiltros ? ` · filtros [${resumenFiltros}]` : ''}...`
        );
      }

      if (!requiereConsulta) {
        const respuestaDirecta = typeof plan.respuesta_directa === 'string' && plan.respuesta_directa.trim()
          ? plan.respuesta_directa.trim()
          : (modulo
              ? `Módulo ${modulo.title}${submodulo ? ` → ${submodulo.title}` : ''}: ${submodulo?.description || modulo.description}`
              : 'No encontré un módulo del sistema relacionado con tu consulta.');

        return adjuntarCuota({
          intencion: modulo ? 'modulo_identificado' : 'sin_coincidencia',
          respuesta: respuestaDirecta,
          datos: {
            modelo: MODELO_OPENROUTER,
            modulo: modulo ? { id: modulo.id, title: modulo.title, section: modulo.section, route: modulo.route } : null,
            submodulo: submodulo ? { id: submodulo.id, title: submodulo.title, route: submodulo.route } : null,
            metodo: null,
            filtros: {},
            ruta: rutaFinal
          }
        });
      }

      if (!metodoValido) {
        return adjuntarCuota({
          intencion: 'metodo_no_disponible',
          respuesta: `Por el momento no tengo habilitada una consulta directa para esa acción en ${modulo?.title || 'ese módulo'}.`,
          datos: {
            modelo: MODELO_OPENROUTER,
            modulo: modulo ? { id: modulo.id, title: modulo.title, section: modulo.section, route: modulo.route } : null,
            submodulo: submodulo ? { id: submodulo.id, title: submodulo.title, route: submodulo.route } : null,
            metodo: plan.metodo_id,
            filtros,
            ruta: rutaFinal
          }
        });
      }

      // PASO 2: Ejecutar consulta SQL filtrada (solo la información necesaria)
      const inicioBD = Date.now();
      console.log(`[Chatbot:${requestId}] 5. Ejecutando método GET filtrado: ${plan.metodo_id}`, {
        branchId,
        empresaId,
        incluirDetalle,
        incluirProductosLista,
        filtros
      });

      let datosConsulta;
      try {
        datosConsulta = await ejecutarMetodoGet({
          metodoId: plan.metodo_id,
          branchId,
          empresaId,
          user,
          filtros,
          incluirDetalle,
          incluirProductosLista,
          onProgress: emitirProgreso
        });
      } catch (errBD) {
        console.error(`[Chatbot:${requestId}] Error ejecutando método GET ${plan.metodo_id}:`, errBD.message);
        return adjuntarCuota({
          intencion: 'error_consulta_bd',
          respuesta: errBD.message || 'No se pudo consultar la base de datos.',
          datos: {
            modelo: MODELO_OPENROUTER,
            modulo: modulo ? { id: modulo.id, title: modulo.title, section: modulo.section, route: modulo.route } : null,
            submodulo: submodulo ? { id: submodulo.id, title: submodulo.title, route: submodulo.route } : null,
            metodo: plan.metodo_id,
            filtros,
            ruta: rutaFinal
          }
        });
      }

      const bdElapsedMs = Date.now() - inicioBD;
      const datosJson = JSON.stringify(datosConsulta);
      const totalInfo = datosConsulta?.total_coincidencias ?? datosConsulta?.mostrados;
      if (totalInfo !== undefined) {
        emitirProgreso(`Procesando ${totalInfo} registros filtrados...`);
      }

      console.log(`[Chatbot:${requestId}] 5b. Datos filtrados obtenidos de BD (${bdElapsedMs}ms)`, {
        metodo: plan.metodo_id,
        filtros,
        payloadChars: datosJson.length,
        preview: datosJson.slice(0, 300)
      });

      if (verificarCancelado()) {
        return { intencion: 'cancelado', respuesta: 'Consulta detenida por el usuario.', datos: null };
      }

      // PASO 3: Enviar los datos filtrados a la IA para redactar la respuesta puntual
      const acciones = construirAccionesUnicas(plan, datosConsulta);
      const datosParaIA = (
        plan.consulta_unica &&
        plan.registro_unico_por_orden &&
        Array.isArray(datosConsulta?.registros) &&
        datosConsulta.registros.length > 1
      )
        ? { ...datosConsulta, registros: [datosConsulta.registros[0]] }
        : datosConsulta;
      const datosJsonParaIA = JSON.stringify(datosParaIA);
      const usarReasoningRedaccion = (
        (Array.isArray(datosParaIA?.registros) && datosParaIA.registros.length > 1) ||
        datosJsonParaIA.length > 2000
      );

      emitirProgreso('Redactando respuesta final...');
      const { rawContent: respuestaAnalizada } = await invocarIA({
        apiKey,
        requestId,
        paso: '6.',
        etiquetaPaso: 'Redacción',
        maxTokens: 3200,
        reasoning: usarReasoningRedaccion ? { effort: 'low' } : { enabled: false },
        signal,
        consumoIA,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT_ANALISTA },
          {
            role: 'user',
            content: `${formatearConsultaConHistorial(mensaje, bloqueHistorial, 'Pregunta actual del usuario a responder')}
Área consultada: ${modulo?.title || plan.modulo_id || 'N/A'}${submodulo ? ` → ${submodulo.title}` : ''}
Filtros aplicados: ${JSON.stringify(filtros)}${acciones.length > 0 ? `\nNota: Debajo de tu respuesta el usuario tendrá un botón para abrir la ficha completa (${acciones.map((a) => a.label).join(', ')}); puedes mencionarlo brevemente en lenguaje natural si omites ítems.` : ''}
Datos obtenidos (JSON):
${datosJsonParaIA}`
          }
        ]
      });

      return adjuntarCuota({
        intencion: 'consulta_bd_completada',
        respuesta: respuestaAnalizada || 'Consulta completada, pero el modelo no generó texto de resumen.',
        datos: {
          modelo: MODELO_OPENROUTER,
          modulo: modulo ? { id: modulo.id, title: modulo.title, section: modulo.section, route: modulo.route } : null,
          submodulo: submodulo ? { id: submodulo.id, title: submodulo.title, route: submodulo.route } : null,
          metodo: plan.metodo_id,
          filtros,
          ruta: rutaFinal,
          acciones,
          resultadoBD: datosConsulta
        }
      });
    } catch (error) {
      if (signal?.aborted || error?.name === 'CanceledError' || error?.code === 'ERR_CANCELED') {
        console.log(`[Chatbot:${requestId}] Consulta cancelada por el usuario`);
        return {
          intencion: 'cancelado',
          respuesta: 'Consulta detenida por el usuario.',
          datos: null
        };
      }

      const status = error.response?.status || null;
      const detalle = error.response?.data?.error?.message || error.message;
      const rawError = error.response?.data || null;

      console.error(`[Chatbot:${requestId}] Error en OpenRouter`, {
        status,
        code: error.code || null,
        detalle,
        rawError
      });

      const modeloFallido = error._modeloIntentado || modeloActivoTurno || MODELO_OPENROUTER;

      if (esErrorModeloPagoONoDisponible(status, detalle)) {
        const estado = obtenerEstadoModelo(modeloFallido);
        const motivo = status === 402 || /paid|unavailable for free|credits/i.test(String(detalle || ''))
          ? 'El modelo dejó de ser gratuito o requiere pago'
          : 'El modelo no está disponible en OpenRouter';
        estado.esGratuito = false;
        estado.bloqueado = true;
        estado.motivoBloqueo = motivo;
        await notificarAlertaModelo({
          modelo: modeloFallido,
          motivo,
          detalle: `HTTP ${status || 'N/A'} - ${detalle}`
        });
        return adjuntarCuota({
          intencion: 'modelo_no_gratuito',
          respuesta: 'El chatbot fue detenido automáticamente porque los modelos configurados dejaron de ser gratuitos o no están disponibles. Se envió una alerta por correo al administrador.',
          datos: { modelo: modeloFallido, status, motivo }
        });
      }

      if (status === 401 || status === 403) {
        await notificarAlertaModelo({
          modelo: modeloFallido,
          motivo: 'Error de autenticación/permisos con OpenRouter',
          detalle: `HTTP ${status} - ${detalle}`
        });
      }

      if (esErrorLimiteDiarioOpenRouter(status, detalle)) {
        reiniciarTrackerSiCambioDiaUtc();
        cuotaTracker.baseRemota = cuotaTracker.limite;
        cuotaTracker.llamadasDesdeBase = 0;
        return adjuntarCuota({
          intencion: 'limite_diario',
          respuesta: `Se alcanzó el límite diario de ${cuotaTracker.limite} consultas gratuitas en OpenRouter. Intenta nuevamente mañana.`,
          datos: { modelo: modeloFallido, status }
        });
      }

      if (status === 503 || status === 429 || status === 502) {
        return adjuntarCuota({
          intencion: 'servicio_saturado',
          respuesta: 'Los proveedores del modelo están saturados o no respondieron tras el reintento. Intenta de nuevo en unos segundos.',
          datos: { modelo: modeloFallido, status }
        });
      }

      if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
        return adjuntarCuota({
          intencion: 'timeout',
          respuesta: 'Los modelos tardaron demasiado en responder. Intenta nuevamente.',
          datos: { modelo: modeloFallido, status: 504 }
        });
      }

      if (!error.response) {
        return adjuntarCuota({
          intencion: 'error_red',
          respuesta: 'No se pudo conectar con el servicio de IA en este momento (error de red). Verifica tu conexión e intenta nuevamente.',
          datos: { modelo: modeloFallido, status: null }
        });
      }

      throw new Error(`Error al consultar OpenRouter: ${detalle}`);
    }
  }
}

CerebroIA.construirAccionesUnicas = construirAccionesUnicas;
CerebroIA.CORREO_ALERTA_MODELO = CORREO_ALERTA_MODELO;

module.exports = CerebroIA;
