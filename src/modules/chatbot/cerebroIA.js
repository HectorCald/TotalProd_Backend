const axios = require('axios');
const { obtenerFechaBolivia } = require('../../utils/fechaRangeHelper');
const EmailService = require('../../services/emailService');
const MODULES_CONTEXT = require('./context/modules');
const { existeMetodoGet, ejecutarMetodoGet } = require('./context/ejecutorMetodos');

const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';
const OPENROUTER_KEY_URL = 'https://openrouter.ai/api/v1/key';
const OPENROUTER_MODELS_URL = 'https://openrouter.ai/api/v1/models';
const MODELO_OPENROUTER = 'nvidia/nemotron-3-ultra-550b-a55b:free';
const LIMITE_DIARIO_DEFECTO = 800;
const CORREO_ALERTA_MODELO = 'hi.hector20@gmail.com';
const CACHE_VERIFICACION_MODELO_MS = 5 * 60 * 1000;
const COOLDOWN_ALERTA_EMAIL_MS = 60 * 60 * 1000;

const emailService = new EmailService();

const estadoModelo = {
  verificadoEn: 0,
  esGratuito: true,
  bloqueado: false,
  motivoBloqueo: null,
  ultimaAlertaEn: 0,
  ultimoMotivoAlerta: null
};

const notificarAlertaModelo = async ({ motivo, detalle }) => {
  const ahora = Date.now();
  const yaNotificadoReciente =
    estadoModelo.ultimoMotivoAlerta === motivo &&
    (ahora - estadoModelo.ultimaAlertaEn) < COOLDOWN_ALERTA_EMAIL_MS;

  if (yaNotificadoReciente) return;

  estadoModelo.ultimaAlertaEn = ahora;
  estadoModelo.ultimoMotivoAlerta = motivo;

  try {
    const res = await emailService.sendChatbotModelAlert({
      toEmail: CORREO_ALERTA_MODELO,
      modelo: MODELO_OPENROUTER,
      motivo,
      detalle
    });
    console.log('[Chatbot] Alerta de modelo enviada por correo:', {
      destino: CORREO_ALERTA_MODELO,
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

const verificarModeloGratuito = async () => {
  if (estadoModelo.bloqueado) {
    return { ok: false, motivo: estadoModelo.motivoBloqueo };
  }

  const ahora = Date.now();
  if (estadoModelo.verificadoEn > 0 && (ahora - estadoModelo.verificadoEn) < CACHE_VERIFICACION_MODELO_MS) {
    return { ok: estadoModelo.esGratuito, motivo: estadoModelo.motivoBloqueo };
  }

  try {
    const { data } = await axios.get(OPENROUTER_MODELS_URL, { timeout: 10000 });
    const lista = Array.isArray(data?.data) ? data.data : [];
    const modeloInfo = lista.find((m) => m.id === MODELO_OPENROUTER);

    if (!modeloInfo) {
      const motivo = 'El modelo ya no está disponible en OpenRouter';
      estadoModelo.verificadoEn = ahora;
      estadoModelo.esGratuito = false;
      estadoModelo.bloqueado = true;
      estadoModelo.motivoBloqueo = motivo;
      await notificarAlertaModelo({
        motivo,
        detalle: `No se encontró el slug "${MODELO_OPENROUTER}" en ${OPENROUTER_MODELS_URL}.`
      });
      return { ok: false, motivo };
    }

    const promptPrice = Number(modeloInfo.pricing?.prompt ?? -1);
    const completionPrice = Number(modeloInfo.pricing?.completion ?? -1);
    const sigueGratis = promptPrice === 0 && completionPrice === 0;

    estadoModelo.verificadoEn = ahora;
    estadoModelo.esGratuito = sigueGratis;

    if (!sigueGratis) {
      const motivo = 'El modelo dejó de ser gratuito y pasó a ser de pago';
      estadoModelo.bloqueado = true;
      estadoModelo.motivoBloqueo = motivo;
      await notificarAlertaModelo({
        motivo,
        detalle: `Pricing actual reportado por OpenRouter: prompt=${modeloInfo.pricing?.prompt}, completion=${modeloInfo.pricing?.completion}.`
      });
      return { ok: false, motivo };
    }

    return { ok: true, motivo: null };
  } catch (err) {
    // Si falla la consulta de catálogo por red temporal, no bloquear innecesariamente antes de llamar
    console.warn('[Chatbot] No se pudo verificar catálogo de modelos OpenRouter:', err.message);
    return { ok: true, motivo: null };
  }
};

// OpenRouter actualiza free_model_daily_requests con cierto retraso; combinamos el dato remoto
// con un contador por día UTC para reflejar de inmediato cada llamada real al modelo.
const cuotaTracker = {
  diaUtc: new Date().toISOString().slice(0, 10),
  baseRemota: null,
  llamadasDesdeBase: 0,
  limite: LIMITE_DIARIO_DEFECTO
};

const reiniciarTrackerSiCambioDiaUtc = () => {
  const hoyUtc = new Date().toISOString().slice(0, 10);
  if (cuotaTracker.diaUtc !== hoyUtc) {
    cuotaTracker.diaUtc = hoyUtc;
    cuotaTracker.baseRemota = null;
    cuotaTracker.llamadasDesdeBase = 0;
  }
};

const registrarLlamadaOpenRouter = () => {
  reiniciarTrackerSiCambioDiaUtc();
  cuotaTracker.llamadasDesdeBase += 1;
};

const construirPromptClasificador = () => {
  const ahora = new Date();
  const hoy = obtenerFechaBolivia(ahora);
  const hace30Dias = obtenerFechaBolivia(new Date(ahora.getTime() - 30 * 24 * 60 * 60 * 1000));
  return `Eres Carlos, el asistente de TotalProd. Fecha actual (hora Bolivia -04:00): ${hoy}. Ventana por defecto (últimos 30 días): desde ${hace30Dias} hasta ${hoy}.
IMPORTANTE: Cada pregunta es completamente independiente (no tienes memoria de preguntas anteriores).

REGLAS ESTRICTAS:
1. NO respondas con conocimiento general ni inventes datos o funciones fuera del catálogo.
2. Actúa como si entraras a la vista del módulo en la app, abrieras su panel de filtros (FilterMultiple) y eligieras ÚNICAMENTE los filtros necesarios para NO traer toda la base de datos.
3. Sobre fechas:
   - Si el usuario NO menciona una fecha o rango específico en su mensaje, NO pongas "fecha" en "filtros" (el sistema aplicará automáticamente el rango de los últimos 30 días: ${hace30Dias} a ${hoy}).
   - Si el usuario SÍ menciona una fecha, mes, año o rango (ej. "en octubre", "desde agosto", "el 15 de septiembre", "año pasado"), llena "filtros.fecha": { "inicio": "YYYY-MM-DD", "fin": "YYYY-MM-DD" } exactamente como pidió, sin importar qué tan antigua sea.
4. Analiza la pregunta del usuario y determina:
   - Qué "modulo_id" (y "submodulo_id" si aplica) del catálogo JSON corresponde.
   - Si pide datos reales ("requiere_consulta": true), elige el "metodo_id" exacto del módulo y llena "filtros" usando EXCLUSIVAMENTE los filtros declarados en "acceptedFilters" / "filters" de ese módulo/método.
   - Si el método tiene "supportsDetail": true y el usuario pide datos que vienen en su detalle separado (qué productos se vendieron/pidieron/cotizaron, pagos parciales/abonos de deudas, detalle de productos en conteos), marca "incluir_detalle": true.
   - Ejemplos:
     * "cuanto me debe mi cliente hector" -> modulo_id: "deudas", metodo_id: "deudas.getAll", incluir_detalle: false, filtros: { "cliente_nombre": "hector" }
     * "que abonos o pagos parciales hizo hector" -> modulo_id: "deudas", metodo_id: "deudas.getAll", incluir_detalle: true, filtros: { "cliente_nombre": "hector" }
     * "que le vendi a mi cliente pedro quispe" -> modulo_id: "movimientos", submodulo_id: "movimientos-almacen", metodo_id: "movimientosAlmacen.getAll", incluir_detalle: true, filtros: { "cliente_nombre": "pedro quispe", "tipo": "salida", "estado": "finalizado", "sort_order": "fecha_desc" }
     * "ventas de hoy" -> modulo_id: "movimientos", submodulo_id: "movimientos-almacen", metodo_id: "movimientosAlmacen.getResumenBalance", incluir_detalle: false, filtros: { "tipo": "salida", "estado": "finalizado", "fecha": { "inicio": "${hoy}", "fin": "${hoy}" } }
     * "productos con mas stock" -> modulo_id: "almacen", submodulo_id: "almacen-gestionar", metodo_id: "productsAlmacen.getAll", incluir_detalle: false, filtros: { "sort_order": "stock_desc" }
   - Si solo pregunta qué hace un módulo o dónde está ("requiere_consulta": false), responde directo y puntual en "respuesta_directa".
5. Sé MUY directo, al grano y puntual: sin saludos, sin despedidas ni relleno.
6. Responde ÚNICAMENTE con un objeto JSON válido (sin texto adicional ni bloques markdown):
{
  "modulo_id": "id exacto del módulo o null si ninguno coincide",
  "submodulo_id": "id exacto del submódulo o null si no aplica",
  "requiere_consulta": true o false,
  "metodo_id": "id exacto del método GET o null",
  "incluir_detalle": true o false,
  "filtros": {},
  "respuesta_directa": "Si requiere_consulta es false, respuesta directa y puntual en español."
}

CATÁLOGO DE MÓDULOS, FILTROS Y MÉTODOS GET (JSON):
${JSON.stringify(MODULES_CONTEXT)}`;
};

const SYSTEM_PROMPT_ANALISTA = `Eres Carlos, asistente de TotalProd.
REGLAS ESTRICTAS:
1. Responde ÚNICAMENTE con base en los datos reales filtrados recibidos del sistema en el JSON adjunto.
2. Ten en cuenta que campos agregados como "total_coincidencias", "monto_total_valido", "monto_total_coincidencias" o "saldo_pendiente_total_coincidencias" reflejan TODO el rango consultado (recorrido de 30 en 30) aunque "registros" muestre hasta 40 filas.
3. NO inventes cifras, nombres, fechas, monedas ni datos que no estén en el JSON. Si el JSON tiene montos sin moneda, exprésalos en Bs.
4. Sé MUY directo, al grano y puntual: sin saludos, sin despedidas ni relleno innecesario.
5. Responde en texto plano (sin asteriscos ** ni formato markdown) y sin incluir IDs internos salvo que el usuario los pida.
6. Si no hubo coincidencias (total_coincidencias === 0 o lista vacía) y "rango_fecha.por_defecto_30_dias" es true, indica en una frase corta que no hubo resultados desde el "rango_fecha.inicio" (últimos 30 días) y que puede indicar una fecha anterior si lo necesita.
7. Si muestras una lista, muestra máximo 10 elementos relevantes junto al total de coincidencias.`;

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

const llamarOpenRouter = async ({ apiKey, messages, maxTokens = 1000, requestId, paso }) => {
  const inicioIA = Date.now();
  console.log(`[Chatbot:${requestId}] ${paso} Enviando petición HTTP a OpenRouter...`, {
    modelo: MODELO_OPENROUTER,
    totalMensajes: messages.length
  });

  const response = await axios.post(
    OPENROUTER_URL,
    {
      model: MODELO_OPENROUTER,
      messages,
      temperature: 0.1,
      max_tokens: maxTokens
    },
    {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'X-Title': 'TotalProd Chatbot Carlos'
      },
      timeout: 45000
    }
  );

  const elapsedMs = Date.now() - inicioIA;
  registrarLlamadaOpenRouter();
  const choice = response.data?.choices?.[0];
  const rawContent = choice?.message?.content?.trim() || '';
  const rawReasoning = choice?.message?.reasoning?.trim() || '';

  console.log(`[Chatbot:${requestId}] ${paso} Respuesta de OpenRouter (${elapsedMs}ms)`, {
    httpStatus: response.status,
    finishReason: choice?.finish_reason || null,
    usage: response.data?.usage || null,
    rawContent,
    tieneReasoning: Boolean(rawReasoning),
    reasoningPreview: rawReasoning ? rawReasoning.slice(0, 200) : null
  });

  return { rawContent, elapsedMs };
};

class CerebroIA {
  static async obtenerCuotaDiaria() {
    const apiKey = process.env.KEY_OPEN_ROUTER;
    if (!apiKey) {
      return null;
    }

    reiniciarTrackerSiCambioDiaUtc();

    try {
      const { data } = await axios.get(`${OPENROUTER_KEY_URL}?_=${Date.now()}`, {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Cache-Control': 'no-cache'
        },
        timeout: 8000
      });

      const info = data?.data?.free_model_daily_requests;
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

    const base = cuotaTracker.baseRemota ?? 0;
    const limit = cuotaTracker.limite || LIMITE_DIARIO_DEFECTO;
    const used = Math.min(limit, base + cuotaTracker.llamadasDesdeBase);
    const remaining = Math.max(0, limit - used);
    const porcentaje = Math.min(100, Math.round((used / limit) * 100));
    const agotado = remaining <= 0 || used >= limit;

    return { used, limit, remaining, porcentaje, agotado };
  }

  static async procesarMensaje({ requestId = 'sin-id', mensaje, branchId = null, empresaId = null, user = null, onProgress }) {
    const apiKey = process.env.KEY_OPEN_ROUTER;
    const emitirProgreso = (texto) => {
      if (typeof onProgress === 'function' && texto) {
        onProgress(texto);
      }
    };

    if (!apiKey) {
      console.error(`[Chatbot:${requestId}] KEY_OPEN_ROUTER no está definida en .env`);
      return {
        intencion: 'error_configuracion',
        respuesta: 'Falta configurar KEY_OPEN_ROUTER en el archivo .env del backend.',
        datos: null
      };
    }

    const cuotaPrevia = await CerebroIA.obtenerCuotaDiaria();
    if (cuotaPrevia?.agotado) {
      return {
        intencion: 'limite_diario',
        respuesta: `Se alcanzó el límite diario de ${cuotaPrevia.limit} consultas gratuitas en OpenRouter (${cuotaPrevia.used}/${cuotaPrevia.limit}). Intenta nuevamente mañana.`,
        datos: { modelo: MODELO_OPENROUTER },
        cuota: cuotaPrevia
      };
    }

    const estadoVerificacion = await verificarModeloGratuito();
    if (!estadoVerificacion.ok) {
      console.error(`[Chatbot:${requestId}] Consultas cortadas: ${estadoVerificacion.motivo}`);
      return {
        intencion: 'modelo_no_gratuito',
        respuesta: 'El chatbot fue detenido automáticamente porque el modelo dejó de ser gratuito o no está disponible sin costo. Se envió un aviso por correo al administrador.',
        datos: { modelo: MODELO_OPENROUTER, motivo: estadoVerificacion.motivo },
        cuota: cuotaPrevia
      };
    }

    const adjuntarCuota = async (resultado) => {
      const cuotaActualizada = await CerebroIA.obtenerCuotaDiaria();
      return {
        ...resultado,
        cuota: cuotaActualizada || cuotaPrevia || null
      };
    };

    try {
      // PASO 1: Clasificación de módulo, método GET y filtros de vista (sin historial previo)
      const systemPromptClasificador = construirPromptClasificador();
      emitirProgreso('Analizando módulo y filtros...');
      console.log(`[Chatbot:${requestId}] 2. Analizando intención, módulo y filtros (sin memoria previa)`, {
        systemPromptChars: systemPromptClasificador.length,
        branchId,
        empresaId
      });

      const { rawContent: rawPlan } = await llamarOpenRouter({
        apiKey,
        requestId,
        paso: '3.',
        maxTokens: 1000,
        messages: [
          { role: 'system', content: systemPromptClasificador },
          { role: 'user', content: mensaje }
        ]
      });

      const plan = parsearJSONSeguro(rawPlan);

      if (!plan || typeof plan !== 'object') {
        console.warn(`[Chatbot:${requestId}] No se pudo parsear JSON del clasificador; devolviendo texto plano`);
        return adjuntarCuota({
          intencion: 'respuesta_texto',
          respuesta: rawPlan || 'No pude interpretar tu consulta. Intenta reformularla.',
          datos: { modelo: MODELO_OPENROUTER, modulo: null, submodulo: null, metodo: null, filtros: {}, ruta: null }
        });
      }

      const { modulo, submodulo } = buscarModuloPorId(plan.modulo_id, plan.submodulo_id);
      const rutaFinal = submodulo?.route || modulo?.route || null;
      const requiereConsulta = Boolean(plan.requiere_consulta && plan.metodo_id);
      const metodoValido = requiereConsulta && existeMetodoGet(plan.metodo_id);
      const incluirDetalle = Boolean(plan.incluir_detalle);
      const filtros = limpiarFiltros(plan.filtros, modulo, plan.metodo_id);
      const resumenFiltros = describirFiltros(filtros);

      console.log(`[Chatbot:${requestId}] 4. Plan determinado por Carlos`, {
        modulo: modulo?.id || null,
        submodulo: submodulo?.id || null,
        requiereConsulta,
        metodoId: plan.metodo_id || null,
        incluirDetalle,
        filtros,
        metodoValido
      });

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
          respuesta: `Identifiqué el módulo ${modulo?.title || 'correspondiente'}, pero aún no tengo habilitada una consulta GET para esa acción.`,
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
          onProgress: emitirProgreso
        });
      } catch (errBD) {
        console.error(`[Chatbot:${requestId}] Error ejecutando método GET ${plan.metodo_id}:`, errBD.message);
        return {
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
        };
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

      // PASO 3: Enviar los datos filtrados a la IA para redactar la respuesta puntual
      emitirProgreso('Redactando respuesta final...');
      const { rawContent: respuestaAnalizada } = await llamarOpenRouter({
        apiKey,
        requestId,
        paso: '6.',
        maxTokens: 1000,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT_ANALISTA },
          {
            role: 'user',
            content: `Pregunta del usuario: "${mensaje}"
Módulo: ${modulo?.title || plan.modulo_id || 'N/A'}${submodulo ? ` → ${submodulo.title}` : ''}
Método GET ejecutado: ${plan.metodo_id}
Filtros aplicados: ${JSON.stringify(filtros)}
Datos filtrados obtenidos (JSON):
${datosJson}`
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
          resultadoBD: datosConsulta
        }
      });
    } catch (error) {
      const status = error.response?.status || null;
      const detalle = error.response?.data?.error?.message || error.message;
      const rawError = error.response?.data || null;

      console.error(`[Chatbot:${requestId}] Error en OpenRouter`, {
        status,
        code: error.code || null,
        detalle,
        rawError
      });

      if (esErrorModeloPagoONoDisponible(status, detalle)) {
        const motivo = status === 402 || /paid|unavailable for free|credits/i.test(String(detalle || ''))
          ? 'El modelo dejó de ser gratuito o requiere pago'
          : 'El modelo no está disponible en OpenRouter';
        estadoModelo.esGratuito = false;
        estadoModelo.bloqueado = true;
        estadoModelo.motivoBloqueo = motivo;
        await notificarAlertaModelo({
          motivo,
          detalle: `HTTP ${status || 'N/A'} - ${detalle}`
        });
        return adjuntarCuota({
          intencion: 'modelo_no_gratuito',
          respuesta: 'El chatbot fue detenido automáticamente porque el modelo dejó de ser gratuito o presentó un fallo de disponibilidad. Se envió una alerta por correo al administrador.',
          datos: { modelo: MODELO_OPENROUTER, status, motivo }
        });
      }

      if (status === 401 || status === 403) {
        await notificarAlertaModelo({
          motivo: 'Error de autenticación/permisos con OpenRouter',
          detalle: `HTTP ${status} - ${detalle}`
        });
      }

      if (status === 429 && /free-models-per-day|daily/i.test(String(detalle || ''))) {
        reiniciarTrackerSiCambioDiaUtc();
        cuotaTracker.baseRemota = cuotaTracker.limite;
        cuotaTracker.llamadasDesdeBase = 0;
        return adjuntarCuota({
          intencion: 'limite_diario',
          respuesta: `Se alcanzó el límite diario de ${cuotaTracker.limite} consultas gratuitas en OpenRouter. Intenta nuevamente mañana.`,
          datos: { modelo: MODELO_OPENROUTER, status }
        });
      }

      if (status === 503 || status === 429) {
        return adjuntarCuota({
          intencion: 'servicio_saturado',
          respuesta: 'El proveedor del modelo está saturado temporalmente. Intenta de nuevo en unos segundos.',
          datos: { modelo: MODELO_OPENROUTER, status }
        });
      }

      if (error.code === 'ECONNABORTED') {
        return adjuntarCuota({
          intencion: 'timeout',
          respuesta: 'El modelo tardó demasiado en responder. Intenta nuevamente.',
          datos: { modelo: MODELO_OPENROUTER, status: 504 }
        });
      }

      throw new Error(`Error al consultar OpenRouter: ${detalle}`);
    }
  }
}

module.exports = CerebroIA;
