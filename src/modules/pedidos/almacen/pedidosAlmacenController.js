const pedidosAlmacen = require('./pedidosAlmacen');

class pedidosAlmacenController {

  static async _handleRequest(res, actionName, req, handlerFn, options = {}) {
    const {
      requireAuth = true,
      validateSucuId = false,
      validateEmpresaId = false,
      validatePedidoId = false,
      successStatus = 200,
      errorStatus = 400,
      customValidation = null
    } = options;

    try {
      if (requireAuth) {
        const userId = req.user?.id;
        if (!userId) {
          return res.status(401).json({
            success: false,
            message: 'Usuario no autenticado'
          });
        }
      }

      if (validateSucuId) {
        const sucuId = req.query.sucu_id || req.body.sucu_id || req.user?.sucu_id;
        if (!sucuId) {
          return res.status(400).json({
            success: false,
            message: 'El ID de la sucursal es requerido'
          });
        }
        if (req.query) req.query.sucu_id = sucuId;
        if (req.body) req.body.sucu_id = sucuId;
      }

      if (validateEmpresaId) {
        const empresaId = req.query.empresa_id || req.body.empresa_id || req.user?.empresa_id;
        if (!empresaId) {
          return res.status(400).json({
            success: false,
            message: 'El ID de la empresa es requerido'
          });
        }
        if (req.query) req.query.empresa_id = empresaId;
        if (req.body) req.body.empresa_id = empresaId;
      }

      if (validatePedidoId) {
        const { id } = req.params;
        if (!id) {
          return res.status(400).json({
            success: false,
            message: 'El ID del pedido es requerido'
          });
        }
      }

      if (customValidation) {
        const validationResult = await customValidation();
        if (validationResult) {
          const message = typeof validationResult === 'string' ? validationResult : validationResult.message;
          const status = validationResult.status || 400;
          return res.status(status).json({
            success: false,
            message
          });
        }
      }

      const result = await handlerFn();

      if (!result.success) {
        const finalErrorStatus = result.status || (actionName === 'getById' && !result.data ? 404 : errorStatus);
        return res.status(finalErrorStatus).json(result);
      }

      return res.status(successStatus).json(result);
    } catch (error) {
      console.error(`Error en pedidosAlmacenController.${actionName}:`, error);
      return res.status(500).json({
        success: false,
        message: 'Ocurrió un error inesperado'
      });
    }
  }

  // Obtener todos los pedidos de la sucursal
  static async getAll(req, res) {
    return pedidosAlmacenController._handleRequest(res, 'getAll', req, async () => {
      const { sucu_id } = req.query;
      const page = parseInt(req.query.page) || 1;
      const limit = parseInt(req.query.limit) || 10;
      const searchQuery = req.query.search || null;
      const estado = req.query.estado || null;
      const ordenamiento = req.query.ordenamiento || 'fecha_desc';
      const responsableId = req.query.responsable_id || null;

      let filtroFecha = null;
      if (req.query.fecha_inicio || req.query.fecha_fin) {
        filtroFecha = {
          inicio: req.query.fecha_inicio || null,
          fin: req.query.fecha_fin || null
        };
      }

      return await pedidosAlmacen.getAll(sucu_id, page, limit, searchQuery, estado, ordenamiento, responsableId, filtroFecha);
    }, {
      validateSucuId: true
    });
  }

  // Crear pedido
  static async create(req, res) {
    const { sucursal_destino_id, observaciones, precio_id, agrupado, productos, fecha, total } = req.body;
    const sucu_id = req.headers['x-sucu-id'] || req.body.sucu_id;
    const rawUserId = req.user?.id || null;
    const userType = req.user?.type;
    const user_id = userType === 'employee' ? null : rawUserId;
    const personal_id = userType === 'employee' ? rawUserId : null;

    if (!sucu_id) return res.status(400).json({ success: false, message: 'Sucursal no especificada' });
    if (!sucursal_destino_id) return res.status(400).json({ success: false, message: 'Sucursal destino requerida' });
    if (!precio_id) return res.status(400).json({ success: false, message: 'Precio requerido' });
    if (!productos || productos.length === 0) return res.status(400).json({ success: false, message: 'Debe incluir al menos un producto' });

    return pedidosAlmacenController._handleRequest(res, 'create', req, async () => {
      return await pedidosAlmacen.create({
        user_id,
        personal_id,
        sucu_id,
        sucursal_destino_id,
        observaciones: observaciones || null,
        precio_id,
        agrupado: !!agrupado,
        fecha,
        total: total !== undefined && total !== null ? parseFloat(total) : null,
        productos
      });
    }, { successStatus: 201 });
  }

  // Actualizar pedido
  static async update(req, res) {
    const { observaciones, precio_id, agrupado, productos, sucursal_destino_id, fecha, total } = req.body;
    const { id } = req.params;

    if (!id) return res.status(400).json({ success: false, message: 'ID del pedido es requerido' });
    if (!precio_id) return res.status(400).json({ success: false, message: 'Precio requerido' });
    if (!productos || productos.length === 0) return res.status(400).json({ success: false, message: 'Debe incluir al menos un producto' });
    if (!sucursal_destino_id) return res.status(400).json({ success: false, message: 'Sucursal destino requerida' });

    return pedidosAlmacenController._handleRequest(res, 'update', req, async () => {
      return await pedidosAlmacen.update(id, {
        observaciones: observaciones || null,
        precio_id,
        sucursal_destino_id,
        agrupado: !!agrupado,
        fecha,
        total: total !== undefined && total !== null ? parseFloat(total) : null,
        productos
      });
    });
  }

  // Eliminar pedido
  static async delete(req, res) {
    const { id } = req.params;
    return pedidosAlmacenController._handleRequest(res, 'delete', req, async () => {
      return await pedidosAlmacen.delete(id);
    }, {
      validatePedidoId: true
    });
  }

  // Obtener un pedido por ID
  static async getById(req, res) {
    return pedidosAlmacenController._handleRequest(res, 'getById', req, async () => {
      const { id } = req.params;
      return await pedidosAlmacen.getById(id);
    }, {
      validatePedidoId: true
    });
  }

  // Obtener productos de un pedido de forma separada
  static async getProductos(req, res) {
    return pedidosAlmacenController._handleRequest(res, 'getProductos', req, async () => {
      const { id } = req.params;
      return await pedidosAlmacen.getProductos(id);
    }, {
      validatePedidoId: true
    });
  }

  // Obtener solicitantes únicos
  static async getSolicitantesUnicos(req, res) {
    return pedidosAlmacenController._handleRequest(res, 'getSolicitantesUnicos', req, async () => {
      const { sucu_id } = req.query;
      return await pedidosAlmacen.getSolicitantesUnicos(sucu_id);
    }, {
      validateSucuId: true
    });
  }

  // Obtener cantidad y suma total de pedidos por mes del año actual
  static async getPedidosAnuales(req, res) {
    return pedidosAlmacenController._handleRequest(res, 'getPedidosAnuales', req, async () => {
      const { sucu_id } = req.query;
      return await pedidosAlmacen.getPedidosAnuales(sucu_id);
    }, {
      validateSucuId: true
    });
  }

  // Actualizar estado del pedido
  static async updateEstado(req, res) {
    const { id } = req.params;
    const { estado, movimiento_salida_id, deuda_id, movimiento_entrada_id } = req.body;

    if (!estado) {
      return res.status(400).json({
        success: false,
        message: 'Nuevo estado es requerido'
      });
    }

    // Validar estados permitidos
    const estadosPermitidos = ['Pendiente', 'Entregado', 'Completado', 'Cancelado'];
    if (!estadosPermitidos.includes(estado)) {
      return res.status(400).json({
        success: false,
        message: 'Estado no válido. Estados permitidos: Pendiente, Entregado, Completado, Cancelado'
      });
    }

    return pedidosAlmacenController._handleRequest(res, 'updateEstado', req, async () => {
      return await pedidosAlmacen.updateEstado(id, estado, movimiento_salida_id, deuda_id, movimiento_entrada_id);
    }, {
      validatePedidoId: true
    });
  }

  // Vincular salida existente al pedido por código de movimiento
  static async vincularSalida(req, res) {
    const { id } = req.params;
    const { codigo } = req.body;
    const sucuId = req.headers['x-sucu-id'] || req.query.sucu_id || req.body.sucu_id || req.user?.sucu_id || null;

    if (!codigo || !String(codigo).trim()) {
      return res.status(400).json({
        success: false,
        message: 'El código del movimiento es requerido'
      });
    }

    return pedidosAlmacenController._handleRequest(res, 'vincularSalida', req, async () => {
      return await pedidosAlmacen.vincularSalida(id, codigo, sucuId);
    }, {
      validatePedidoId: true
    });
  }

  // Desvincular salida asociada al pedido sin anular el movimiento
  static async desvincularSalida(req, res) {
    const { id } = req.params;
    const sucuId = req.headers['x-sucu-id'] || req.query.sucu_id || req.body?.sucu_id || req.user?.sucu_id || null;

    return pedidosAlmacenController._handleRequest(res, 'desvincularSalida', req, async () => {
      return await pedidosAlmacen.desvincularSalida(id, sucuId);
    }, {
      validatePedidoId: true
    });
  }

}

module.exports = pedidosAlmacenController;
