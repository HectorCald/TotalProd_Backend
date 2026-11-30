const { supabase } = require('../../config/supabase');
const { aplicarFiltroFecha, normalizarFechaEntrada, calcularResumenAnualPorMes, sumarPorMetodoEnRango } = require('../../utils/fechaRangeHelper');
const { normalizeSearchTokens } = require('../../utils/searchHelper');

class gastos {

    // Obtener todos los gastos sin límite (Optimizado para reportes/balance y exportación)
    static async getAllSinLimite(sucuId, filtroFecha = null, search = '', metodoPago = null, proveedorId = null, ordenamiento = 'fecha_desc') {
        try {
            if (!sucuId) return { success: false, message: 'No hay sucursal seleccionada' };
            let query = supabase
                .from('gastos')
                .select(`
                    *,
                    proveedor:proveedor_id (
                        id,
                        name
                    ),
                    user:user_id (
                        id,
                        first_name,
                        last_name
                    ),
                    personal:personal_id (
                        id,
                        first_name,
                        last_name
                    )
                `)
                .eq('sucu_id', sucuId);

            const searchTokens = normalizeSearchTokens(search);
            if (searchTokens.length > 0) {
                const orFilters = searchTokens.flatMap(token => ([
                    `concepto.ilike.%${token}%`,
                    `metodo_pago.ilike.%${token}%`
                ]));
                query = query.or(orFilters.join(','));
            }

            if (metodoPago) {
                query = query.eq('metodo_pago', metodoPago);
            }

            if (proveedorId) {
                if (String(proveedorId).includes(',')) {
                    query = query.in('proveedor_id', String(proveedorId).split(',').filter(Boolean));
                } else {
                    query = query.eq('proveedor_id', proveedorId);
                }
            }

            query = aplicarFiltroFecha(query, 'fecha_gasto', filtroFecha, 'date');

            switch (ordenamiento) {
                case 'fecha_desc':
                    query = query.order('fecha_gasto', { ascending: false });
                    break;
                case 'fecha_asc':
                    query = query.order('fecha_gasto', { ascending: true });
                    break;
                case 'valor_desc':
                    query = query.order('valor', { ascending: false });
                    break;
                case 'valor_asc':
                    query = query.order('valor', { ascending: true });
                    break;
                case 'concepto_asc':
                    query = query.order('concepto', { ascending: true });
                    break;
                case 'concepto_desc':
                    query = query.order('concepto', { ascending: false });
                    break;
                default:
                    query = query.order('fecha_gasto', { ascending: false });
            }

            const { data, error } = await query;
            if (error) {
                console.error('Error al obtener los gastos sin límite:', error);
                return { success: false, message: 'Error al obtener los gastos sin límite', error };
            }
            if (!data || data.length === 0) return { success: true, data: [] };

            const processedData = data.map(gasto => {
                let valor = gasto.valor;
                if (typeof valor === 'string') {
                    valor = parseFloat(valor.replace(',', '.')) || 0;
                } else {
                    valor = parseFloat(valor) || 0;
                }
                const processedGasto = {
                    ...gasto,
                    valor
                };

                if (gasto.user) {
                    processedGasto.user = {
                        ...gasto.user,
                        name: `${gasto.user.first_name || ''} ${gasto.user.last_name || ''}`.trim()
                    };
                }

                if (gasto.personal) {
                    processedGasto.personal = {
                        ...gasto.personal,
                        name: `${gasto.personal.first_name || ''} ${gasto.personal.last_name || ''}`.trim()
                    };
                }

                return processedGasto;
            });

            return { success: true, data: processedData };
        } catch (error) {
            console.error('Error en gastos.getAllSinLimite:', error);
            return { success: false, message: 'Error interno del servidor', error };
        }
    }

    // Obtener todos los gastos con paginación y filtros
    static async getAll(page = 1, limit = 30, search = '', metodoPago = null, proveedorId = null, ordenamiento = 'fecha_desc', sucuIdParam = null, filtroFecha = null) {
        try {
            const sucuId = sucuIdParam;
            if (!sucuId) {
                return {
                    success: false,
                    message: 'No hay sucursal seleccionada'
                };
            }

            const currentPage = parseInt(page, 10) > 0 ? parseInt(page, 10) : 1;
            const perPage = parseInt(limit, 10) > 0 ? parseInt(limit, 10) : 30;
            const offset = (currentPage - 1) * perPage;

            let query = supabase
                .from('gastos')
                .select(`
                    *,
                    proveedor:proveedor_id (
                        id,
                        name
                    ),
                    user:user_id (
                        id,
                        first_name,
                        last_name
                    ),
                    personal:personal_id (
                        id,
                        first_name,
                        last_name
                    )
                `, { count: 'estimated' })
                .eq('sucu_id', sucuId);

            // Aplicar búsqueda si se proporciona
            const searchTokens = normalizeSearchTokens(search);
            if (searchTokens.length > 0) {
                const orFilters = searchTokens.flatMap(token => ([
                    `concepto.ilike.%${token}%`,
                    `metodo_pago.ilike.%${token}%`
                ]));
                query = query.or(orFilters.join(','));
            }

            // Aplicar filtro de método de pago
            if (metodoPago) {
                query = query.eq('metodo_pago', metodoPago);
            }

            // Aplicar filtro de proveedor
            if (proveedorId) {
                query = query.eq('proveedor_id', proveedorId);
            }

            // Aplicar filtro de fecha si se proporciona (columna tipo DATE)
            query = aplicarFiltroFecha(query, 'fecha_gasto', filtroFecha, 'date');

            // Aplicar ordenamiento
            switch (ordenamiento) {
                case 'fecha_desc':
                    query = query.order('fecha_gasto', { ascending: false });
                    break;
                case 'fecha_asc':
                    query = query.order('fecha_gasto', { ascending: true });
                    break;
                case 'valor_desc':
                    query = query.order('valor', { ascending: false });
                    break;
                case 'valor_asc':
                    query = query.order('valor', { ascending: true });
                    break;
                case 'concepto_asc':
                    query = query.order('concepto', { ascending: true });
                    break;
                case 'concepto_desc':
                    query = query.order('concepto', { ascending: false });
                    break;
                default:
                    query = query.order('fecha_gasto', { ascending: false });
            }

            // Aplicar paginación
            query = query.range(offset, offset + perPage - 1);

            const { data, error, count } = await query;

            if (error) {
                console.error('Error al obtener gastos:', error);
                throw new Error('Error al obtener los gastos');
            }

            // Obtener ids de gastos para buscar en pedidos_acopio
            const gastoIds = (data || []).map(g => g.id);
            let pedidosAcopioMap = new Map();
            if (gastoIds.length > 0) {
                const { data: pedidosAsociados } = await supabase
                    .from('pedidos_acopio')
                    .select('id, gasto_id, gasto_otros_id')
                    .or(`gasto_id.in.(${gastoIds.join(',')}),gasto_otros_id.in.(${gastoIds.join(',')})`);
                
                if (pedidosAsociados) {
                    pedidosAsociados.forEach(p => {
                        if (p.gasto_id) pedidosAcopioMap.set(p.gasto_id, p.id);
                        if (p.gasto_otros_id) pedidosAcopioMap.set(p.gasto_otros_id, p.id);
                    });
                }
            }

            // Procesar los datos para agregar el campo name a user y personal
            const processedData = (data || []).map(gasto => {
                const processedGasto = { 
                    ...gasto,
                    pedido_acopio_id: pedidosAcopioMap.get(gasto.id) || null
                };
                
                // Procesar user
                if (gasto.user) {
                    processedGasto.user = {
                        ...gasto.user,
                        name: `${gasto.user.first_name} ${gasto.user.last_name}`.trim()
                    };
                }
                
                // Procesar personal
                if (gasto.personal) {
                    processedGasto.personal = {
                        ...gasto.personal,
                        name: `${gasto.personal.first_name} ${gasto.personal.last_name}`.trim()
                    };
                }
                
                return processedGasto;
            });

            const totalItems = count || 0;
            const totalPages = perPage > 0 ? Math.ceil(totalItems / perPage) : 0;
            const hasNextPage = currentPage < totalPages;
            const hasPreviousPage = currentPage > 1 && totalPages > 0;

            return {
                success: true,
                data: processedData,
                pagination: {
                    currentPage,
                    totalPages,
                    totalItems,
                    itemsPerPage: perPage,
                    hasNextPage,
                    hasPreviousPage
                }
            };

        } catch (error) {
            console.error('Error en getAll gastos:', error);
            return {
                success: false,
                message: error.message || 'Error al obtener los gastos'
            };
        }
    }

    // Crear un nuevo gasto
    static async create(gastoData) {
        try {
            const { user_id, personal_id, sucu_id, branch_id, fecha_gasto, valor, concepto, metodo_pago, proveedor_id, movimiento_entrada_id, movimiento_acopio_entrada_id } = gastoData;
            const targetBranchId = branch_id || sucu_id;
            const fechaFinal = normalizarFechaEntrada(fecha_gasto);

            const dbData = {
                fecha_gasto: fechaFinal,
                valor,
                concepto,
                metodo_pago,
                proveedor_id: proveedor_id || null,
                movimiento_entrada_id: movimiento_entrada_id || null,
                movimiento_acopio_entrada_id: movimiento_acopio_entrada_id || null
            };

            // Solo agregar user_id o personal_id si tienen valor
            if (user_id && user_id !== null) {
                dbData.user_id = user_id;
            }
            if (personal_id && personal_id !== null) {
                dbData.personal_id = personal_id;
            }
            if (targetBranchId && targetBranchId !== null) {
                dbData.sucu_id = targetBranchId;
            }

            const { data, error } = await supabase
                .from('gastos')
                .insert([dbData])
                .select(`
                    *,
                    proveedor:proveedor_id (
                        id,
                        name
                    )
                `)
                .single();

            if (error) {
                console.error('Error al crear gasto:', error);
                throw new Error('Error al crear el gasto');
            }

            return {
                success: true,
                data: data,
                message: 'Gasto creado correctamente'
            };

        } catch (error) {
            console.error('Error en create gasto:', error);
            return {
                success: false,
                message: error.message || 'Error al crear el gasto'
            };
        }
    }

    // Actualizar un gasto
    static async update(id, updateData) {
        try {
            const { fecha_gasto, valor, concepto, metodo_pago, proveedor_id } = updateData;

            const dbData = {
                valor,
                concepto,
                metodo_pago,
                proveedor_id: proveedor_id || null
            };

            if (fecha_gasto) {
                dbData.fecha_gasto = normalizarFechaEntrada(fecha_gasto, false);
            }

            const { data, error } = await supabase
                .from('gastos')
                .update(dbData)
                .eq('id', id)
                .select(`
                    *,
                    proveedor:proveedor_id (
                        id,
                        name
                    )
                `)
                .single();

            if (error) {
                console.error('Error al actualizar gasto:', error);
                throw new Error('Error al actualizar el gasto');
            }

            return {
                success: true,
                data: data,
                message: 'Gasto actualizado correctamente'
            };

        } catch (error) {
            console.error('Error en update gasto:', error);
            return {
                success: false,
                message: error.message || 'Error al actualizar el gasto'
            };
        }
    }

    // Eliminar un gasto
    static async delete(id) {
        try {
            const { error } = await supabase
                .from('gastos')
                .delete()
                .eq('id', id);

            if (error) {
                console.error('Error al eliminar gasto:', error);
                // Manejo específico de errores de llave foránea (asociado a movimiento)
                const rawMsg = (error.message || '').toLowerCase();
                if (error.code === '23503' || rawMsg.includes('foreign key') || rawMsg.includes('referential integrity')) {
                    return {
                        success: false,
                        message: 'No se puede eliminar este gasto porque está asociado a un movimiento. Anule/elimine el movimiento primero.'
                    };
                }
                return {
                    success: false,
                    message: error.message || 'Error al eliminar el gasto'
                };
            }

            return {
                success: true,
                message: 'Gasto eliminado correctamente'
            };

        } catch (error) {
            console.error('Error en delete gasto:', error);
            return {
                success: false,
                message: error.message || 'Error al eliminar el gasto'
            };
        }
    }

    // Obtener un gasto por ID
    static async getById(id) {
        try {
            const { data, error } = await supabase
                .from('gastos')
                .select(`
                    *,
                    proveedor:proveedor_id (
                        id,
                        name
                    ),
                    user:user_id (
                        id,
                        first_name,
                        last_name
                    ),
                    personal:personal_id (
                        id,
                        first_name,
                        last_name
                    ),
                    sucursal:sucu_id (
                        id,
                        name
                    )
                `)
                .eq('id', id)
                .single();

            if (error) {
                console.error('Error al obtener gasto por ID:', error);
                throw new Error('Error al obtener el gasto');
            }

            // Procesar los datos para agregar el campo name a user y personal
            let processedData = { ...data };
            
            // Procesar user
            if (data.user) {
                processedData.user = {
                    ...data.user,
                    name: `${data.user.first_name} ${data.user.last_name}`.trim()
                };
            }
            
            // Procesar personal
            if (data.personal) {
                processedData.personal = {
                    ...data.personal,
                    name: `${data.personal.first_name} ${data.personal.last_name}`.trim()
                };
            }

            return {
                success: true,
                data: processedData
            };

        } catch (error) {
            console.error('Error en getById gasto:', error);
            return {
                success: false,
                message: error.message || 'Error al obtener el gasto'
            };
        }
    }

    // Verificar si un gasto está asociado a algún movimiento
    static async isAssociatedWithMovement(gastoId) {
        try {
            // Revisar si el gasto mismo tiene las FKs
            const { data: gastoSelf, error: gastoError } = await supabase
                .from('gastos')
                .select('movimiento_entrada_id, movimiento_acopio_entrada_id')
                .eq('id', gastoId)
                .single();
                
            if (gastoSelf && (gastoSelf.movimiento_entrada_id || gastoSelf.movimiento_acopio_entrada_id)) {
                return true;
            }

            // Revisar asociación con movimientos de acopio (si el movimiento apunta al gasto)
            const { data: acopioData, error: acopioError } = await supabase
                .from('movimientos_acopio')
                .select('id')
                .eq('gasto_id', gastoId)
                .limit(1);

            if (acopioError) {
                console.error('Error verificando asociación de gasto (acopio):', acopioError);
            }

            if (acopioData && acopioData.length > 0) return true;

            // Revisar asociación con movimientos de almacén (si el movimiento apunta al gasto)
            const { data: almacenData, error: almacenError } = await supabase
                .from('movimientos_almacen')
                .select('id')
                .eq('gasto_id', gastoId)
                .limit(1);

            if (almacenError) {
                console.error('Error verificando asociación de gasto (almacén):', almacenError);
            }

            // Revisar asociación con pedidos_acopio (si el pedido de acopio apunta al gasto)
            const { data: pedidosAcopioData, error: pedidosAcopioError } = await supabase
                .from('pedidos_acopio')
                .select('id')
                .or(`gasto_id.eq.${gastoId},gasto_otros_id.eq.${gastoId}`)
                .limit(1);

            if (pedidosAcopioError) {
                console.error('Error verificando asociación de gasto (pedidos_acopio):', pedidosAcopioError);
            }

            if (pedidosAcopioData && pedidosAcopioData.length > 0) return true;

            return !!(almacenData && almacenData.length > 0);
        } catch (error) {
            console.error('Error en isAssociatedWithMovement:', error);
            return false;
        }
    }

    // Obtener únicamente la cantidad de gastos/compras registrados de un proveedor específico por su ID
    static async getTotalByProveedor(proveedorId) {
        try {
            if (!proveedorId) {
                return {
                    success: false,
                    message: 'El ID del proveedor es requerido'
                };
            }

            const { count, error } = await supabase
                .from('gastos')
                .select('id', { count: 'exact', head: true })
                .eq('proveedor_id', proveedorId);

            if (error) {
                console.error('Error al obtener cantidad de compras del proveedor:', error);
                return {
                    success: false,
                    message: 'Error al obtener las compras del proveedor',
                    error
                };
            }

            return {
                success: true,
                data: {
                    proveedor_id: proveedorId,
                    total_compras: count || 0
                }
            };
        } catch (error) {
            console.error('Error en gastos.getTotalByProveedor:', error);
            return {
                success: false,
                message: 'Error interno del servidor',
                error
            };
        }
    }

    // Obtener las últimas compras de producto vinculadas a entradas de movimientos_acopio (vía pedidos_acopio)
    static async getUltimasComprasAcopioByProveedor(proveedorId, limit = 5) {
        try {
            if (!proveedorId) {
                return {
                    success: false,
                    message: 'El ID del proveedor es requerido'
                };
            }

            const parsedLimit = Math.max(1, Math.min(10, parseInt(limit, 10) || 5));

            const { data, error } = await supabase
                .from('pedidos_acopio')
                .select(`
                    id,
                    fecha,
                    fecha_entregado,
                    cantidad_entregada,
                    movimiento_entrada_id,
                    gasto:gasto_id!inner (
                        id,
                        concepto,
                        valor,
                        fecha_gasto,
                        proveedor_id
                    )
                `)
                .eq('gasto.proveedor_id', proveedorId)
                .not('movimiento_entrada_id', 'is', null)
                .not('gasto_id', 'is', null)
                .gte('cantidad_entregada', 1)
                .order('fecha_entregado', { ascending: false, nullsFirst: false })
                .order('fecha', { ascending: false })
                .limit(parsedLimit);

            if (error) {
                console.error('Error al obtener últimas compras acopio del proveedor:', error);
                return {
                    success: false,
                    message: 'Error al obtener las últimas compras del proveedor',
                    error
                };
            }

            const compras = (data || []).map((row) => {
                const gastoRow = Array.isArray(row.gasto) ? row.gasto[0] : row.gasto;
                const rawValor = gastoRow?.valor;
                const valorTotal = typeof rawValor === 'string'
                    ? (parseFloat(rawValor.replace(',', '.')) || 0)
                    : (parseFloat(rawValor) || 0);

                const rawCantidad = row.cantidad_entregada;
                const cantidadKg = typeof rawCantidad === 'string'
                    ? (parseFloat(rawCantidad.replace(',', '.')) || 0)
                    : (parseFloat(rawCantidad) || 0);

                const costoPorKilo = cantidadKg > 0
                    ? parseFloat((valorTotal / cantidadKg).toFixed(2))
                    : 0;

                return {
                    id: gastoRow?.id || row.id,
                    pedido_id: row.id,
                    movimiento_entrada_id: row.movimiento_entrada_id,
                    concepto: gastoRow?.concepto || 'Compra de producto',
                    fecha: gastoRow?.fecha_gasto || row.fecha_entregado || row.fecha || null,
                    valor_total: parseFloat(valorTotal.toFixed(2)),
                    cantidad_entregada: cantidadKg,
                    costo_por_kilo: costoPorKilo
                };
            });

            return {
                success: true,
                data: compras
            };
        } catch (error) {
            console.error('Error en gastos.getUltimasComprasAcopioByProveedor:', error);
            return {
                success: false,
                message: 'Error interno del servidor',
                error
            };
        }
    }

    // Obtener cantidad y suma total de gastos por mes del año actual
    static async getGastosAnuales(sucuId) {
        try {
            if (!sucuId) {
                return { success: false, message: 'No hay sucursal seleccionada' };
            }

            const data = await calcularResumenAnualPorMes({
                buildQuery: () => supabase
                    .from('gastos')
                    .select('fecha_gasto, valor')
                    .eq('sucu_id', sucuId),
                campoFecha: 'fecha_gasto',
                campoValor: 'valor',
                tipoColumna: 'date'
            });

            return { success: true, data };
        } catch (error) {
            console.error('Error en gastos.getGastosAnuales:', error);
            return { success: false, message: 'Error interno del servidor', error };
        }
    }

    // Obtener solo totales (general y por método de pago) para Balance
    static async getResumenBalance(sucuId, filtroFecha = null) {
        try {
            if (!sucuId) {
                return { success: false, message: 'No hay sucursal seleccionada' };
            }

            const data = await sumarPorMetodoEnRango({
                buildQuery: () => supabase
                    .from('gastos')
                    .select('metodo_pago, valor')
                    .eq('sucu_id', sucuId),
                campoFecha: 'fecha_gasto',
                campoMetodo: 'metodo_pago',
                campoValor: 'valor',
                filtroFecha,
                tipoColumna: 'date'
            });

            return { success: true, data };
        } catch (error) {
            console.error('Error en gastos.getResumenBalance:', error);
            return { success: false, message: 'Error interno del servidor', error };
        }
    }
}

module.exports = gastos;