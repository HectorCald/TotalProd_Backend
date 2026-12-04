const CerebroIA = require('./cerebroIA');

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
      const { mensaje } = req.body || {};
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
      if (usarStream) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.flushHeaders?.();
      }
      res.on('close', () => {
        if (!res.writableEnded) {
          abortController.abort();
        }
      });

      const resultado = await CerebroIA.procesarMensaje({
        requestId,
        mensaje: mensaje.trim(),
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

      if (abortController.signal.aborted || res.writableEnded) {
        if (!res.writableEnded) res.end();
        return;
      }

      console.log(`[Chatbot:${requestId}] 7. Respuesta enviada al cliente`, {
        elapsedMs: Date.now() - inicioTotal,
        intencion: resultado?.intencion,
        modulo: resultado?.datos?.modulo?.id || null,
        submodulo: resultado?.datos?.submodulo?.id || null,
        metodo: resultado?.datos?.metodo || null
      });

      if (usarStream) {
        enviarEventoSSE({
          type: 'done',
          success: true,
          message: 'Mensaje procesado exitosamente',
          data: resultado
        });
        return res.end();
      }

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
