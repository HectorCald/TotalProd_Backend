const CerebroIA = require('./cerebroIA');
const EmailService = require('../../services/emailService');
const { supabase } = require('../../config/supabase');

const emailService = new EmailService();

const resolverIdentidadConsulta = async ({ user, branchId, empresaId }) => {
  const userId = user?.id || null;
  const userType = user?.type || null;

  let remitente = {
    id: userId,
    nombre: null,
    email: null,
    tipo: userType === 'employee' ? 'Personal' : (userType ? 'Propietario' : 'Usuario'),
    cargo: null
  };
  let sucursal = null;
  let empresa = null;

  try {
    const tareas = [];

    if (userId) {
      if (userType === 'employee') {
        tareas.push(
          supabase
            .from('staff')
            .select('first_name, last_name, email, cargos:position_id(name)')
            .eq('id', userId)
            .maybeSingle()
            .then(({ data }) => {
              if (data) {
                const nombre = [data.first_name, data.last_name].filter(Boolean).join(' ').trim();
                remitente.nombre = nombre || data.email || userId;
                remitente.email = data.email || null;
                remitente.cargo = data.cargos?.name || null;
              }
            })
        );
      } else {
        tareas.push(
          supabase
            .from('users')
            .select('first_name, last_name, email')
            .eq('id', userId)
            .maybeSingle()
            .then(({ data }) => {
              if (data) {
                const nombre = [data.first_name, data.last_name].filter(Boolean).join(' ').trim();
                remitente.nombre = nombre || data.email || userId;
                remitente.email = data.email || null;
              }
            })
        );
      }
    }

    if (branchId) {
      tareas.push(
        supabase
          .from('branches')
          .select('name, empresas(name)')
          .eq('id', branchId)
          .maybeSingle()
          .then(({ data }) => {
            if (data) {
              sucursal = data.name || null;
              if (!empresa && data.empresas?.name) {
                empresa = data.empresas.name;
              }
            }
          })
      );
    }

    if (empresaId && !empresa) {
      tareas.push(
        supabase
          .from('empresas')
          .select('name')
          .eq('id', empresaId)
          .maybeSingle()
          .then(({ data }) => {
            if (data?.name && !empresa) {
              empresa = data.name;
            }
          })
      );
    }

    await Promise.allSettled(tareas);
  } catch (err) {
    console.warn('[Chatbot] No se pudo resolver identidad completa para el correo:', err.message);
  }

  if (!remitente.nombre) {
    remitente.nombre = userId || 'Usuario';
  }

  return { remitente, sucursal, empresa };
};

const enviarRegistroConsultaCorreo = async ({ requestId, user, branchId, empresaId, pregunta, resultado, duracionMs }) => {
  try {
    if (!resultado?.respuesta || resultado?.intencion === 'cancelado') return;
    const { remitente, sucursal, empresa } = await resolverIdentidadConsulta({ user, branchId, empresaId });
    const res = await emailService.sendChatbotQueryLog({
      toEmail: CerebroIA.CORREO_ALERTA_MODELO,
      remitente,
      sucursal,
      empresa,
      pregunta,
      respuesta: resultado.respuesta,
      intencion: resultado.intencion || null,
      modulo: resultado.datos?.modulo?.title || resultado.datos?.modulo?.id || null,
      metodo: resultado.datos?.metodo || null,
      modelo: resultado.datos?.modelo || null,
      duracionMs,
      consumoIA: resultado.datos?.consumoIA || null
    });
    if (!res?.success) {
      console.warn(`[Chatbot:${requestId}] No se pudo enviar registro de consulta por correo:`, res?.error);
    }
  } catch (err) {
    console.error(`[Chatbot:${requestId}] Error enviando correo de consulta:`, err.message);
  }
};

class chatbotController {
  static async obtenerCuota(req, res) {
    try {
      const cuota = await CerebroIA.obtenerCuotaDiaria();
      if (!cuota) {
        return res.status(503).json({
          success: false,
          message: 'No se pudo consultar la cuota diaria de OpenRouter'
        });
      }
      return res.status(200).json({
        success: true,
        data: cuota
      });
    } catch (error) {
      console.error('Error en chatbotController.obtenerCuota:', error.message);
      return res.status(500).json({
        success: false,
        message: 'Error al consultar la cuota diaria'
      });
    }
  }

  static async procesarMensaje(req, res) {
    const requestId = `chat-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const inicioTotal = Date.now();
    const usarStream = Boolean(
      req.body?.stream === true ||
      req.query?.stream === '1' ||
      req.headers?.accept?.includes('text/event-stream')
    );

    const enviarEventoSSE = (payload) => {
      if (!res.writableEnded) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    try {
      const { mensaje, historial } = req.body || {};
      const branchId =
        req.body?.branch_id ||
        req.body?.sucu_id ||
        req.query?.branch_id ||
        req.query?.sucu_id ||
        req.user?.sucursal_id ||
        null;

      const empresaId =
        req.body?.empresa_id ||
        req.body?.company_id ||
        req.query?.empresa_id ||
        req.query?.company_id ||
        req.user?.empresa_id ||
        req.user?.company_id ||
        null;

      console.log(`[Chatbot:${requestId}] 1. Mensaje recibido en controlador`, {
        userId: req.user?.id || null,
        userType: req.user?.type || null,
        branchId,
        empresaId,
        usarStream,
        mensaje: typeof mensaje === 'string' ? mensaje.slice(0, 200) : mensaje
      });

      if (!mensaje || typeof mensaje !== 'string' || !mensaje.trim()) {
        console.warn(`[Chatbot:${requestId}] Validación fallida: mensaje vacío o inválido`);
        return res.status(400).json({
          success: false,
          message: 'El mensaje es requerido'
        });
      }

      const abortController = new AbortController();
      let heartbeatTimer = null;
      if (usarStream) {
        req.setTimeout?.(0);
        res.setTimeout?.(0);
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders?.();
        heartbeatTimer = setInterval(() => {
          if (!res.writableEnded && !abortController.signal.aborted) {
            res.write(': keep-alive\n\n');
          }
        }, 10000);
      }
      res.on('close', () => {
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        if (!res.writableEnded) {
          abortController.abort();
        }
      });

      let resultado;
      try {
        resultado = await CerebroIA.procesarMensaje({
          requestId,
          mensaje: mensaje.trim(),
          historial: Array.isArray(historial) ? historial : [],
          branchId,
          empresaId,
          user: req.user,
          signal: abortController.signal,
          onProgress: usarStream
            ? (textoProgreso) => {
                if (!abortController.signal.aborted && !res.writableEnded) {
                  console.log(`[Chatbot:${requestId}] Progreso -> ${textoProgreso}`);
                  enviarEventoSSE({ type: 'status', message: textoProgreso });
                }
              }
            : undefined
        });
      } finally {
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
      }

      if (abortController.signal.aborted || res.writableEnded) {
        if (!res.writableEnded) res.end();
        return;
      }

      const elapsedMs = Date.now() - inicioTotal;
      console.log(`[Chatbot:${requestId}] 7. Respuesta enviada al cliente`, {
        elapsedMs,
        intencion: resultado?.intencion,
        modulo: resultado?.datos?.modulo?.id || null,
        submodulo: resultado?.datos?.submodulo?.id || null,
        metodo: resultado?.datos?.metodo || null
      });

      const dispararRegistroCorreo = () => {
        setImmediate(() => {
          void enviarRegistroConsultaCorreo({
            requestId,
            user: req.user,
            branchId,
            empresaId,
            pregunta: mensaje.trim(),
            resultado,
            duracionMs: elapsedMs
          });
        });
      };

      if (usarStream) {
        enviarEventoSSE({
          type: 'done',
          success: true,
          message: 'Mensaje procesado exitosamente',
          data: resultado
        });
        dispararRegistroCorreo();
        return res.end();
      }

      dispararRegistroCorreo();
      return res.status(200).json({
        success: true,
        message: 'Mensaje procesado exitosamente',
        data: resultado
      });
    } catch (error) {
      console.error(`[Chatbot:${requestId}] Error en controlador (${Date.now() - inicioTotal}ms):`, error.message);

      if (usarStream && res.headersSent) {
        enviarEventoSSE({
          type: 'error',
          success: false,
          message: error.message || 'Error al procesar el mensaje del chatbot'
        });
        return res.end();
      }

      return res.status(500).json({
        success: false,
        message: error.message || 'Error al procesar el mensaje del chatbot'
      });
    }
  }
}

module.exports = chatbotController;
