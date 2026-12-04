const { supabase } = require('../../../config/supabase');
const { aplicarFiltroFecha, calcularResumenAnualPorMes } = require('../../../utils/fechaRangeHelper');
const { buildSearchWildcard } = require('../../../utils/searchHelper');
const {
  buildOrIlikePattern,
  isPositiveIntegerSearch,
  getEmpresaContextBySucuId,
  findMatchingProductIds,
  findMatchingBranchScopedIds,
  addIdInFilter,
  fetchUnionSearch
} = require('../../../utils/almacenSearchHelper');

class pedidosAlmacen {

  // Obtener todos los pedidos de la sucursal (pedidos que hizo o que están destinados a esta sucursal)
  static async getAll(sucuId, page = 1, limit = 10, searchQuery = null, estado = null, ordenamiento = 'fecha_desc', responsableId = null, filtroFecha = null) {
    try {

      if (!sucuId) {
        throw new Error('ID de la sucursal es requerido');
      }

      const offset = (page - 1) * limit;
      const searchTerm = typeof searchQuery === 'string' ? searchQuery.trim() : '';

      // Configurar ordenamiento
      let orderBy = 'fecha';
      let ascending = false;

      switch (ordenamiento) {
        case 'fecha_asc':
          orderBy = 'fecha';
          ascending = true;
          break;
        case 'fecha_desc':
          orderBy = 'fecha';
          ascending = false;
          break;
        case 'estado_asc':
          orderBy = 'estado';
          ascending = true;
          break;
        case 'estado_desc':
          orderBy = 'estado';
          ascending = false;
          break;
        default:
          orderBy = 'fecha';
          ascending = false;
      }

      const selectFields = `
        *,
        sucursal:sucursal_id (
          id,
          name
        ),
        sucursal_destino:sucursal_destino_id (
          id,
          name
        ),
        cliente:cliente_id (
          id,
          name
        ),
        precio:prices_types (
          id,
          name
        )
      `;

      let normalizedResponsableId = null;
      if (responsableId && responsableId !== 'null' && responsableId !== 'undefined') {
        // Mantener como string para evitar problemas con UUIDs y TEXT IDs
        normalizedResponsableId = String(responsableId);
      }

      const applyBaseFilters = (baseQuery) => {
        let q = baseQuery.or(`sucursal_id.eq.${sucuId},sucursal_destino_id.eq.${sucuId}`);

        if (estado && estado.trim() !== '') {
          q = q.eq('estado', estado);
        }

        if (normalizedResponsableId) {
          q = q.or(`user_id.eq.${normalizedResponsableId},personal_id.eq.${normalizedResponsableId}`);
        }

        return aplicarFiltroFecha(q, 'fecha', filtroFecha);
      };

      let pedidos = [];
      let totalCount = 0;
      let hasNextPage = false;

      if (searchTerm) {
        const { empresaId, branchIds } = await getEmpresaContextBySucuId(supabase, sucuId);
        const branchWildcard = buildSearchWildcard(searchTerm) || searchTerm;
        const [productIds, clienteMatches, branchesResult] = await Promise.all([
          findMatchingProductIds(supabase, searchTerm),
          findMatchingBranchScopedIds(supabase, 'clients', searchTerm, branchIds),
          empresaId
            ? supabase.from('branches').select('id').eq('empresa_id', empresaId).ilike('name', `%${branchWildcard}%`)
            : Promise.resolve({ data: [] })
        ]);

        const sucursalMatches = (branchesResult?.data || []).map(b => b.id);
        const pattern = buildOrIlikePattern(searchTerm);
        const wildcardPattern = buildOrIlikePattern(searchTerm, { wildcard: true });
        const orFilters = [];
        const extraInFilters = [];

        if (isPositiveIntegerSearch(searchTerm)) {
          orFilters.push(`numero_pedido.eq.${Number(searchTerm)}`);
        }

        orFilters.push(
          `codigo.ilike.${pattern}`,
          `observaciones.ilike.${wildcardPattern}`
        );

        addIdInFilter(orFilters, extraInFilters, 'cliente_id', clienteMatches);
        addIdInFilter(orFilters, extraInFilters, 'sucursal_id', sucursalMatches);
        addIdInFilter(orFilters, extraInFilters, 'sucursal_destino_id', sucursalMatches);

        const searchResult = await fetchUnionSearch({
          supabase,
          table: 'pedidos_almacen',
          selectString: selectFields,
          detailRelation: {
            table: 'pedido_almacen_detalle',
            column: 'producto_almacen_id'
          },
          applyBaseFilters,
          orderBy,
          ascending,
          page,
          limit,
          orFilters,
          extraInFilters,
          productIds
        });

        if (searchResult.error) {
          throw new Error(`Error al obtener pedidos: ${searchResult.error.message}`);
        }

        pedidos = searchResult.data;
        totalCount = searchResult.total;
        hasNextPage = searchResult.hasNextPage;
      } else {
        const query = applyBaseFilters(
          supabase
            .from('pedidos_almacen')
            .select(selectFields)
        )
          .order(orderBy, { ascending })
          .order('id', { ascending: false })
          .range(offset, offset + limit - 1);

        const countQuery = applyBaseFilters(
          supabase
            .from('pedidos_almacen')
            .select('*', { count: 'estimated', head: true })
        );

        const [{ data, error }, { count, error: countError }] = await Promise.all([query, countQuery]);

        if (error) {
          throw new Error(`Error al obtener pedidos: ${error.message}`);
        }

        if (countError) {
          throw new Error(`Error al contar pedidos: ${countError.message}`);
        }

        pedidos = data || [];
        totalCount = count || 0;
        hasNextPage = page < Math.ceil(totalCount / limit);
      }

      // Si no hay pedidos, retornar array vacío
      if (!pedidos || pedidos.length === 0) {
        return {
          success: true,
          message: 'Pedidos obtenidos exitosamente',
          data: [],
          pagination: {
            currentPage: page,
            totalPages: Math.ceil(totalCount / limit),
            totalItems: totalCount,
            hasNextPage: false
          }
        };
      }

      // Obtener nombres de usuarios y personal para cada pedido (BATCH LOADING)
      const userIds = Array.from(new Set(pedidos.map(p => p.user_id).filter(Boolean)));
      const personalIds = Array.from(new Set(pedidos.map(p => p.personal_id).filter(Boolean)));

      // 1) Usuarios en lote
      const userMap = new Map();
      if (userIds.length > 0) {
        const { data: usersData } = await supabase
          .from('users')
          .select('id, first_name, last_name')
          .in('id', userIds);
        (usersData || []).forEach(u => {
          userMap.set(u.id, {
            id: u.id,
            name: `${u.first_name} ${u.last_name}`.trim()
          });
        });
      }

      // 2) Personal en lote
      const personalMap = new Map();
      if (personalIds.length > 0) {
        const { data: personalData } = await supabase
          .from('staff')
          .select('id, first_name, last_name')
          .in('id', personalIds);
        (personalData || []).forEach(p => {
          personalMap.set(p.id, {
            id: p.id,
            name: `${p.first_name} ${p.last_name}`.trim()
          });
        });
      }

      // Obtener métodos de pago de movimientos de salida para pedidos entregados
      const movimientoSalidaIds = Array.from(new Set(
        pedidos
          .filter(p => p.estado === 'Entregado' && p.movimiento_salida_id)
          .map(p => p.movimiento_salida_id)
      ));

      const movimientoSalidaMap = new Map();
      if (movimientoSalidaIds.length > 0) {
        const { data: movimientosData } = await supabase
          .from('movimientos_almacen')
          .select('id, metodo_pago')
          .in('id', movimientoSalidaIds);

        (movimientosData || []).forEach(m => {
          movimientoSalidaMap.set(m.id, {
            id: m.id,
            metodo_pago: m.metodo_pago
          });
        });
      }

      // Mapear user/personal, movimiento_salida y total directo
      const pedidosConNombres = pedidos.map((pedido) => {
        const user = pedido.user_id ? (userMap.get(pedido.user_id) || null) : null;
        const personal = pedido.personal_id ? (personalMap.get(pedido.personal_id) || null) : null;
        const movimiento_salida = pedido.movimiento_salida_id ? (movimientoSalidaMap.get(pedido.movimiento_salida_id) || null) : null;
        return {
          ...pedido,
          user,
          personal,
          movimiento_salida,
          total: (pedido.total !== undefined && pedido.total !== null) ? (parseFloat(pedido.total) || 0) : 0
        };
      });

      return {
        success: true,
        message: 'Pedidos obtenidos exitosamente',
        data: pedidosConNombres,
        pagination: {
          currentPage: page,
          totalPages: Math.ceil(totalCount / limit),
          totalItems: totalCount,
          hasNextPage
        }
      };

    } catch (error) {
      console.error('Error en pedidosAlmacen.getAll:', error);
      return {
        success: false,
        message: error.message
      };
    }
  }

  // Crear pedido - inserción en lote
  static async create(pedidoData) {
    try {
      const sucu_id = pedidoData.branch_id || pedidoData.sucu_id;
      const { sucursal_destino_id, precio_id, productos, observaciones, agrupado, user_id, personal_id, fecha, total } = pedidoData;

      if (!sucu_id) throw new Error('ID de la sucursal es requerido');
      if (!sucursal_destino_id) throw new Error('ID de la sucursal destino es requerido');
      if (!precio_id) throw new Error('ID del precio es requerido');
      if (!productos || !Array.isArray(productos) || productos.length === 0) throw new Error('Debe incluir al menos un producto');

      // 1. Incrementar total_pedidos de la sucursal (sucursal_id, la que crea el pedido)
      const incrementResult = await this.incrementarTotalPedidosSucursal(sucu_id);
      if (!incrementResult.success) throw new Error(`Error al incrementar contador de pedidos: ${incrementResult.message}`);

      // 2. Obtener el numero_pedido actualizado
      const { data: sucursalActualizada, error: sucursalError } = await supabase
        .from('branches')
        .select('total_pedidos')
        .eq('id', sucu_id)
        .single();

      if (sucursalError) throw new Error(`Error obteniendo total_pedidos: ${sucursalError.message}`);
      const numeroPedido = sucursalActualizada?.total_pedidos || 0;

      // 3. Generar código PA-XXNNNNN
      const genAlfanumerico = () => {
        const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
        const nums = '0123456789';
        const l = () => letras[Math.floor(Math.random() * letras.length)];
        const n = () => nums[Math.floor(Math.random() * nums.length)];
        return `${l()}${l()}${n()}${n()}${n()}`;
      };
      const codigoPedido = `PA-${genAlfanumerico()}`;

      let fechaISO = new Date().toISOString();
      if (fecha) {
        if (typeof fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
          fechaISO = new Date(fecha + 'T12:00:00Z').toISOString();
        } else {
          const parsed = new Date(fecha);
          if (!isNaN(parsed.getTime())) fechaISO = parsed.toISOString();
        }
      }

      // 4. Insertar pedido principal
      const insertData = {
        sucursal_id: sucu_id,
        sucursal_destino_id,
        precio_id,
        observaciones: observaciones || null,
        fecha: fechaISO,
        estado: 'Pendiente',
        agrupado: !!agrupado,
        numero_pedido: numeroPedido,
        codigo: codigoPedido,
        total: (total !== undefined && total !== null) ? Number(total) : null
      };

      if (user_id) insertData.user_id = user_id;
      if (personal_id) insertData.personal_id = personal_id;

      const { data: pedido, error: pedidoError } = await supabase
        .from('pedidos_almacen')
        .insert(insertData)
        .select('id')
        .single();

      if (pedidoError) throw new Error(`Error al crear el pedido: ${pedidoError.message}`);

      // 5. Insertar detalles en lote
      const detalles = productos.map(producto => ({
        pedido_almacen_id: pedido.id,
        producto_almacen_id: producto.id,
        cantidad: Number(producto.cantidad),
        precio: Number(producto.precio) || 0
      }));

      const { error: detallesError } = await supabase
        .from('pedido_almacen_detalle')
        .insert(detalles);

      if (detallesError) {
        await supabase.from('pedidos_almacen').delete().eq('id', pedido.id);
        throw new Error(`Error al crear los detalles del pedido: ${detallesError.message}`);
      }

      return {
        success: true,
        message: 'Pedido creado exitosamente',
        data: {
          id: pedido.id,
          codigo: codigoPedido,
          numero_pedido: numeroPedido,
          estado: 'Pendiente',
          fecha: fechaISO,
          total: (total !== undefined && total !== null) ? Number(total) : null
        }
      };

    } catch (error) {
      console.error('Error en pedidosAlmacen.create:', error);
      return { success: false, message: error.message };
    }
  }

  // Actualizar pedido - inserción en lote de detalles
  static async update(pedidoId, { observaciones, precio_id, sucursal_destino_id, agrupado, productos, fecha, total }) {
    try {
      if (!pedidoId) throw new Error('ID del pedido es requerido');
      if (!precio_id) throw new Error('ID del precio es requerido');
      if (!sucursal_destino_id) throw new Error('ID de la sucursal destino es requerido');
      if (!productos || !Array.isArray(productos) || productos.length === 0) throw new Error('Debe incluir al menos un producto');

      let fechaISO = undefined;
      if (fecha) {
        if (typeof fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
          fechaISO = new Date(fecha + 'T12:00:00Z').toISOString();
        } else {
          const parsed = new Date(fecha);
          if (!isNaN(parsed.getTime())) fechaISO = parsed.toISOString();
        }
      }

      // 1. Actualizar el pedido principal
      const { error: pedidoError } = await supabase
        .from('pedidos_almacen')
        .update({
          observaciones: observaciones || null,
          precio_id,
          sucursal_destino_id,
          agrupado: !!agrupado,
          ...(fechaISO && { fecha: fechaISO }),
          ...(total !== undefined && total !== null && { total: Number(total) })
        })
        .eq('id', pedidoId);

      if (pedidoError) throw new Error(`Error al actualizar el pedido: ${pedidoError.message}`);

      // 2. Eliminar detalles anteriores
      const { error: deleteDetallesError } = await supabase
        .from('pedido_almacen_detalle')
        .delete()
        .eq('pedido_almacen_id', pedidoId);

      if (deleteDetallesError) throw new Error(`Error al eliminar detalles antiguos: ${deleteDetallesError.message}`);

      // 3. Insertar nuevos detalles en lote
      const detalles = productos.map(producto => ({
        pedido_almacen_id: pedidoId,
        producto_almacen_id: producto.id,
        cantidad: Number(producto.cantidad),
        precio: Number(producto.precio) || 0
      }));

      const { error: insertDetallesError } = await supabase
        .from('pedido_almacen_detalle')
        .insert(detalles);

      if (insertDetallesError) {
        throw new Error(`Error al crear los nuevos detalles del pedido: ${insertDetallesError.message}`);
      }

      return {
        success: true,
        message: 'Pedido actualizado exitosamente',
        data: { id: pedidoId }
      };

    } catch (error) {
      console.error('Error en pedidosAlmacen.update:', error);
      return { success: false, message: error.message };
    }
  }

  // Eliminar pedido (elimina primero los detalles, luego el pedido)
  static async delete(pedidoId) {
    try {
      if (!pedidoId) {
        throw new Error('ID del pedido es requerido');
      }

      // 1) PRIMERO: Obtener la sucursal_id del pedido antes de eliminarlo
      const { data: pedido, error: pedidoFetchError } = await supabase
        .from('pedidos_almacen')
        .select('sucursal_id')
        .eq('id', pedidoId)
        .single();

      if (pedidoFetchError) {
        if (pedidoFetchError.code === 'PGRST116') {
          throw new Error('Pedido no encontrado');
        }
        throw new Error(`Error al obtener el pedido: ${pedidoFetchError.message}`);
      }

      const sucursalId = pedido.sucursal_id;

      // 2) SEGUNDO: Eliminar los detalles del pedido
      const { error: detallesError } = await supabase
        .from('pedido_almacen_detalle')
        .delete()
        .eq('pedido_almacen_id', pedidoId);

      if (detallesError) {
        throw new Error(`Error al eliminar los detalles del pedido: ${detallesError.message}`);
      }

      // 3) TERCERO: Eliminar el pedido principal
      const { error: pedidoError } = await supabase
        .from('pedidos_almacen')
        .delete()
        .eq('id', pedidoId);

      if (pedidoError) {
        if (pedidoError.code === 'PGRST116') {
          throw new Error('Pedido no encontrado');
        }
        throw new Error(`Error al eliminar el pedido: ${pedidoError.message}`);
      }

      // 4) CUARTO: Decrementar total_pedidos de la sucursal
      if (sucursalId) {
        await this.decrementarTotalPedidosSucursal(sucursalId);
      }

      return {
        success: true,
        message: 'Pedido eliminado exitosamente'
      };

    } catch (error) {
      console.error('Error en pedidosAlmacen.delete:', error);
      return {
        success: false,
        message: error.message
      };
    }
  }

  // Obtener un pedido por ID
  static async getById(pedidoId) {
    try {
      if (!pedidoId) {
        throw new Error('ID del pedido es requerido');
      }

      const { data: pedido, error } = await supabase
        .from('pedidos_almacen')
        .select(`
          *,
          pedido_almacen_detalle (
            *,
            producto_almacen:producto_almacen_id (
              id,
              name,
              description,
              grup
            )
          ),
          sucursal:sucursal_id (
            id,
            name
          ),
          sucursal_destino:sucursal_destino_id (
            id,
            name
          ),
          cliente:cliente_id (
            id,
            name
          ),
          precio:prices_types (
            id,
            name
          )
        `)
        .eq('id', pedidoId)
        .single();

      if (error) {
        if (error.code === 'PGRST116') {
          throw new Error('Pedido no encontrado');
        }
        throw new Error(`Error al obtener el pedido: ${error.message}`);
      }

      // Obtener nombres de usuario y personal
      let user = null;
      let personal = null;

      // Si tiene user_id, obtener el usuario
      if (pedido.user_id) {
        const { data: userData } = await supabase
          .from('users')
          .select('id, first_name, last_name')
          .eq('id', pedido.user_id)
          .single();
        user = {
          id: userData.id,
          name: `${userData.first_name} ${userData.last_name}`.trim()
        };
      }

      // Si tiene personal_id, obtener el personal
      if (pedido.personal_id) {
        const { data: personalData } = await supabase
          .from('staff')
          .select('id, first_name, last_name')
          .eq('id', pedido.personal_id)
          .single();
        personal = {
          id: personalData.id,
          name: `${personalData.first_name} ${personalData.last_name}`.trim()
        };
      }

      // Obtener método de pago del movimiento de salida si el pedido está entregado
      let movimiento_salida = null;
      if (pedido.estado === 'Entregado' && pedido.movimiento_salida_id) {
        const { data: movimientoData, error: movimientoError } = await supabase
          .from('movimientos_almacen')
          .select('id, metodo_pago')
          .eq('id', pedido.movimiento_salida_id)
          .single();

        if (movimientoData) {
          movimiento_salida = {
            id: movimientoData.id,
            metodo_pago: movimientoData.metodo_pago
          };
        }
      }

      const pedidoConNombres = {
        ...pedido,
        user,
        personal,
        movimiento_salida
      };

      return {
        success: true,
        message: 'Pedido obtenido exitosamente',
        data: pedidoConNombres
      };

    } catch (error) {
      console.error('Error en pedidosAlmacen.getById:', error);
      return {
        success: false,
        message: error.message
      };
    }
  }

  // Obtener productos de un pedido de forma separada
  static async getProductos(pedidoId) {
    try {
      if (!pedidoId) {
        throw new Error('ID del pedido es requerido');
      }

      const { data: detalles, error } = await supabase
        .from('pedido_almacen_detalle')
        .select(`
          *,
          producto_almacen:producto_almacen_id (
            id,
            name,
            description,
            grup
          )
        `)
        .eq('pedido_almacen_id', pedidoId);

      if (error) {
        console.error('Error obteniendo productos del pedido:', error);
        return { success: false, message: 'Error al obtener productos del pedido', error };
      }

      return {
        success: true,
        data: detalles || []
      };
    } catch (error) {
      console.error('Error en pedidosAlmacen.getProductos:', error);
      return {
        success: false,
        message: error.message
      };
    }
  }

  // Actualizar estado del pedido
  static async updateEstado(pedidoId, nuevoEstado, movimientoSalidaId = undefined, deudaId = undefined, movimientoEntradaId = undefined) {
    try {
      if (!pedidoId) {
        throw new Error('ID del pedido es requerido');
      }

      if (!nuevoEstado) {
        throw new Error('Nuevo estado es requerido');
      }

      // Obtener el pedido actual para verificar el estado anterior y la sucursal que hizo el pedido
      const { data: pedidoActual, error: pedidoError } = await supabase
        .from('pedidos_almacen')
        .select('estado, sucursal_id')
        .eq('id', pedidoId)
        .single();

      if (pedidoError) {
        if (pedidoError.code === 'PGRST116') {
          throw new Error('Pedido no encontrado');
        }
        throw new Error(`Error al obtener el pedido: ${pedidoError.message}`);
      }

      const estadoAnterior = pedidoActual.estado;
      const sucursalId = pedidoActual.sucursal_id;

      const updateData = { estado: nuevoEstado };

      // Si se proporciona un movimiento_salida_id (no undefined), agregarlo o limpiarlo
      if (movimientoSalidaId !== undefined) {
        updateData.movimiento_salida_id = movimientoSalidaId;
      }

      // Si se proporciona un movimiento_entrada_id (no undefined), agregarlo o limpiarlo
      if (movimientoEntradaId !== undefined) {
        updateData.movimiento_entrada_id = movimientoEntradaId;
      }

      // Si se proporciona un deuda_id (no undefined), agregarlo o limpiarlo
      if (deudaId !== undefined) {
        updateData.deuda_id = deudaId;
      }

      // SOLO limpiar los campos si el estado es 'Pendiente' (anulación)
      // Cuando se ingresa un pedido (estado 'Completado'), NO se deben limpiar los campos existentes
      if (nuevoEstado === 'Pendiente') {
        updateData.movimiento_salida_id = null;
        updateData.movimiento_entrada_id = null;
        updateData.deuda_id = null;
      }

      const { data, error } = await supabase
        .from('pedidos_almacen')
        .update(updateData)
        .eq('id', pedidoId)
        .select()
        .single();

      if (error) {
        if (error.code === 'PGRST116') {
          throw new Error('Pedido no encontrado');
        }
        throw new Error(`Error al actualizar el pedido: ${error.message}`);
      }

      // Actualizar contador de pedidos en la sucursal que hizo el pedido
      if (sucursalId) {
        // Si el estado cambió de no-Entregado a Entregado, incrementar contador en la sucursal que hizo el pedido
        if (estadoAnterior !== 'Entregado' && nuevoEstado === 'Entregado') {
          await this.incrementarTotalPedidosSucursal(sucursalId);
        }
        // Si el estado cambió de Entregado a no-Entregado, decrementar contador en la sucursal que hizo el pedido
        else if (estadoAnterior === 'Entregado' && nuevoEstado !== 'Entregado') {
          await this.decrementarTotalPedidosSucursal(sucursalId);
        }
      }

      // Obtener el pedido completo actualizado con la información de la sucursal
      const pedidoCompleto = await this.getById(pedidoId);

      return {
        success: true,
        message: 'Estado del pedido actualizado exitosamente',
        data: pedidoCompleto.success ? pedidoCompleto.data : data
      };

    } catch (error) {
      console.error('Error en pedidosAlmacen.updateEstado:', error);
      return {
        success: false,
        message: error.message
      };
    }
  }

  static async _getPedidoParaSalida(pedidoId, sucuId, mensajeSucursal) {
    const { data: pedido, error: pedidoError } = await supabase
      .from('pedidos_almacen')
      .select('id, estado, sucursal_id, sucursal_destino_id, movimiento_salida_id')
      .eq('id', pedidoId)
      .single();

    if (pedidoError) {
      if (pedidoError.code === 'PGRST116') {
        return { error: { success: false, message: 'Pedido no encontrado', status: 404 } };
      }
      throw new Error(`Error al obtener el pedido: ${pedidoError.message}`);
    }

    if (sucuId && String(pedido.sucursal_destino_id) !== String(sucuId)) {
      return {
        error: {
          success: false,
          message: mensajeSucursal,
          status: 403
        }
      };
    }

    return { pedido };
  }

  // Vincular una salida existente por código de movimiento y marcar el pedido como Entregado
  static async vincularSalida(pedidoId, codigoMovimiento, sucuId = null) {
    try {
      if (!pedidoId) {
        throw new Error('ID del pedido es requerido');
      }

      const cleanCodigo = String(codigoMovimiento || '')
        .trim()
        .replace(/^#/, '')
        .toUpperCase();

      if (!cleanCodigo) {
        throw new Error('El código del movimiento es requerido');
      }

      const { pedido, error: accesoError } = await this._getPedidoParaSalida(
        pedidoId,
        sucuId,
        'Solo la sucursal encargada de la entrega puede vincular una salida'
      );
      if (accesoError) return accesoError;

      if (pedido.estado !== 'Pendiente') {
        return {
          success: false,
          message: 'Solo se puede vincular una salida a pedidos en estado Pendiente'
        };
      }

      const { data: movimiento, error: movimientoError } = await supabase
        .from('movimientos_almacen')
        .select('id, codigo, type, estado, sucu_id')
        .eq('codigo', cleanCodigo)
        .limit(1)
        .maybeSingle();

      if (movimientoError) {
        throw new Error(`Error al buscar el movimiento: ${movimientoError.message}`);
      }

      if (!movimiento) {
        return {
          success: false,
          message: `No se encontró ningún movimiento con el código ${cleanCodigo}`
        };
      }

      if (movimiento.type !== 'salida') {
        return {
          success: false,
          message: 'El código ingresado no corresponde a un movimiento de salida'
        };
      }

      if (movimiento.estado === 'anulado') {
        return {
          success: false,
          message: 'No se puede vincular una salida anulada'
        };
      }

      if (String(movimiento.sucu_id) !== String(pedido.sucursal_destino_id)) {
        return {
          success: false,
          message: 'La salida no pertenece a la sucursal que realiza la entrega'
        };
      }

      const { data: pedidoVinculado, error: vinculadoError } = await supabase
        .from('pedidos_almacen')
        .select('id, codigo, numero_pedido')
        .eq('movimiento_salida_id', movimiento.id)
        .neq('id', pedidoId)
        .limit(1)
        .maybeSingle();

      if (vinculadoError) {
        throw new Error(`Error al verificar la salida: ${vinculadoError.message}`);
      }

      if (pedidoVinculado) {
        const refPedido = pedidoVinculado.codigo || `#${pedidoVinculado.numero_pedido || pedidoVinculado.id}`;
        return {
          success: false,
          message: `Esta salida ya está vinculada al pedido ${refPedido}`
        };
      }

      const updateResult = await this.updateEstado(pedidoId, 'Entregado', movimiento.id);
      if (!updateResult.success) {
        return updateResult;
      }

      return {
        ...updateResult,
        message: 'Salida vinculada correctamente'
      };
    } catch (error) {
      console.error('Error en pedidosAlmacen.vincularSalida:', error);
      return {
        success: false,
        message: error.message
      };
    }
  }

  // Desvincular la salida asociada a un pedido y devolverlo a estado Pendiente sin anular el movimiento
  static async desvincularSalida(pedidoId, sucuId = null) {
    try {
      if (!pedidoId) {
        throw new Error('ID del pedido es requerido');
      }

      const { pedido, error: accesoError } = await this._getPedidoParaSalida(
        pedidoId,
        sucuId,
        'Solo la sucursal encargada de la entrega puede desvincular la salida'
      );
      if (accesoError) return accesoError;

      if (pedido.estado !== 'Entregado') {
        return {
          success: false,
          message: 'Solo se puede desvincular la salida de pedidos en estado Entregado'
        };
      }

      if (!pedido.movimiento_salida_id) {
        return {
          success: false,
          message: 'El pedido no tiene una salida vinculada'
        };
      }

      const updateResult = await this.updateEstado(pedidoId, 'Pendiente', null);
      if (!updateResult.success) {
        return updateResult;
      }

      return {
        ...updateResult,
        message: 'Salida desvinculada correctamente'
      };
    } catch (error) {
      console.error('Error en pedidosAlmacen.desvincularSalida:', error);
      return {
        success: false,
        message: error.message
      };
    }
  }

  // Incrementar el contador de pedidos en una sucursal
  static async incrementarTotalPedidosSucursal(sucursalId) {
    try {
      if (!sucursalId) {
        throw new Error('ID de la sucursal es requerido');
      }

      // Primero obtener el valor actual
      const { data: sucursal, error: fetchError } = await supabase
        .from('branches')
        .select('total_pedidos')
        .eq('id', sucursalId)
        .single();

      if (fetchError) {
        console.error('Error al obtener total_pedidos actual:', fetchError);
        return {
          success: false,
          message: `Error al obtener total_pedidos actual: ${fetchError.message}`
        };
      }

      // Incrementar el valor
      const nuevoTotal = (sucursal.total_pedidos || 0) + 1;

      const { error } = await supabase
        .from('branches')
        .update({ total_pedidos: nuevoTotal })
        .eq('id', sucursalId);

      if (error) {
        console.error('Error al incrementar total_pedidos:', error);
        return {
          success: false,
          message: `Error al incrementar total_pedidos: ${error.message}`
        };
      }

      return {
        success: true,
        message: 'Total de pedidos incrementado correctamente'
      };

    } catch (error) {
      console.error('Error en incrementarTotalPedidosSucursal:', error);
      return {
        success: false,
        message: `Error en incrementarTotalPedidosSucursal: ${error.message}`
      };
    }
  }

  // Decrementar el contador de pedidos en una sucursal
  static async decrementarTotalPedidosSucursal(sucursalId) {
    try {
      if (!sucursalId) {
        throw new Error('ID de la sucursal es requerido');
      }

      // Primero obtener el valor actual
      const { data: sucursal, error: fetchError } = await supabase
        .from('branches')
        .select('total_pedidos')
        .eq('id', sucursalId)
        .single();

      if (fetchError) {
        console.error('Error al obtener total_pedidos actual:', fetchError);
        return;
      }

      // Decrementar el valor (no puede ser menor a 0)
      const nuevoTotal = Math.max((sucursal.total_pedidos || 0) - 1, 0);

      const { error } = await supabase
        .from('branches')
        .update({ total_pedidos: nuevoTotal })
        .eq('id', sucursalId);

      if (error) {
        console.error('Error al decrementar total_pedidos:', error);
        // No lanzar error para no interrumpir el flujo principal
      }

    } catch (error) {
      console.error('Error en decrementarTotalPedidosSucursal:', error);
      // No lanzar error para no interrumpir el flujo principal
    }
  }

  // Obtener solicitantes únicos (solo IDs de user_id y personal_id)
  static async getSolicitantesUnicos(sucuId) {
    try {
      if (!sucuId) {
        throw new Error('ID de la sucursal es requerido');
      }

      // Obtener solo los IDs únicos de user_id y personal_id
      const { data: pedidos, error } = await supabase
        .from('pedidos_almacen')
        .select('user_id, personal_id')
        .or(`sucursal_id.eq.${sucuId},sucursal_destino_id.eq.${sucuId}`);

      if (error) {
        throw new Error(`Error al obtener solicitantes: ${error.message}`);
      }

      // Extraer IDs únicos
      const userIds = new Set();
      const personalIds = new Set();

      pedidos.forEach(pedido => {
        if (pedido.user_id) {
          userIds.add(pedido.user_id);
        }
        if (pedido.personal_id) {
          personalIds.add(pedido.personal_id);
        }
      });

      // Obtener nombres de usuarios y personal
      const solicitantes = [];

      // Obtener usuarios
      if (userIds.size > 0) {
        const { data: usersData } = await supabase
          .from('users')
          .select('id, first_name, last_name')
          .in('id', Array.from(userIds));

        if (usersData) {
          usersData.forEach(user => {
            solicitantes.push({
              id: user.id,
              name: `${user.first_name || ''} ${user.last_name || ''}`.trim() || 'Usuario desconocido',
              tipo: 'user',
              user_id: user.id,
              personal_id: null
            });
          });
        }
      }

      // Obtener personal
      if (personalIds.size > 0) {
        const { data: personalData } = await supabase
          .from('staff')
          .select('id, first_name, last_name')
          .in('id', Array.from(personalIds));

        if (personalData) {
          personalData.forEach(personal => {
            solicitantes.push({
              id: personal.id,
              name: `${personal.first_name || ''} ${personal.last_name || ''}`.trim() || 'Personal desconocido',
              tipo: 'personal',
              user_id: null,
              personal_id: personal.id
            });
          });
        }
      }

      // Ordenar por nombre
      solicitantes.sort((a, b) => a.name.localeCompare(b.name));

      return {
        success: true,
        message: 'Solicitantes obtenidos exitosamente',
        data: solicitantes
      };

    } catch (error) {
      console.error('Error en pedidosAlmacen.getSolicitantesUnicos:', error);
      return {
        success: false,
        message: error.message
      };
    }
  }

  // Obtener cantidad y suma total de pedidos por mes del año actual
  static async getPedidosAnuales(sucuId) {
    try {
      if (!sucuId) {
        throw new Error('ID de la sucursal es requerido');
      }

      const data = await calcularResumenAnualPorMes({
        buildQuery: () => supabase
          .from('pedidos_almacen')
          .select('fecha, total')
          .or(`sucursal_id.eq.${sucuId},sucursal_destino_id.eq.${sucuId}`)
          .neq('estado', 'Cancelado'),
        campoFecha: 'fecha',
        campoValor: 'total'
      });

      return {
        success: true,
        data
      };
    } catch (error) {
      console.error('Error en pedidosAlmacen.getPedidosAnuales:', error);
      return {
        success: false,
        message: error.message
      };
    }
  }

}

module.exports = pedidosAlmacen;