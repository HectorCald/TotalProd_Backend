const { supabase } = require('../../../config/supabase');
const deudas = require('../../deudas/deudas');
const { aplicarFiltroFecha, obtenerFechaBolivia, calcularResumenAnualPorMes, sumarPorMetodoEnRango } = require('../../../utils/fechaRangeHelper');
const {
    buildOrIlikePattern,
    isPositiveIntegerSearch,
    getEmpresaContextBySucuId,
    findMatchingProductIds,
    findMatchingBranchScopedIds,
    addIdInFilter,
    fetchUnionSearch
} = require('../../../utils/almacenSearchHelper');

class movimientosAlmacen {

    // Obtener todos los movimientos de una sucursal
    static async getAll(sucuId, page = 1, limit = 30, tipo = null, estado = null, ordenamiento = 'fecha_desc', search = null, clienteId = null, filtroFecha = null) {
        try {
            const offset = (page - 1) * limit;
            const ascending = ordenamiento === 'fecha_asc';
            const searchTerm = typeof search === 'string' ? search.trim() : '';

            const selectFields = `
                *,
                cliente:clients(id, name),
                proveedor:suppliers(id, name),
                precio:prices_types(id, name),
                sucursal:sucu_id(id, name),
                user:user_id(id, first_name, last_name),
                personal:personal_id(id, first_name, last_name)
            `;

            const applyBaseFilters = (baseQuery) => {
                let q = baseQuery.eq('sucu_id', sucuId);

                if (tipo) {
                    q = q.eq('type', tipo);
                }

                if (estado) {
                    q = q.eq('estado', estado);
                }

                if (clienteId) {
                    const clienteIds = String(clienteId)
                        .split(',')
                        .map(id => id.trim())
                        .filter(Boolean);
                    if (clienteIds.length > 1) {
                        q = q.in('cliente_id', clienteIds);
                    } else if (clienteIds.length === 1) {
                        q = q.eq('cliente_id', clienteIds[0]);
                    }
                }

                return aplicarFiltroFecha(q, 'fecha', filtroFecha);
            };

            let movimientos = [];
            let totalCount = 0;
            let hasNextPage = false;

            if (searchTerm) {
                const { branchIds } = await getEmpresaContextBySucuId(supabase, sucuId);
                const [productIds, clienteMatches, proveedorMatches] = await Promise.all([
                    findMatchingProductIds(supabase, searchTerm),
                    findMatchingBranchScopedIds(supabase, 'clients', searchTerm, branchIds),
                    findMatchingBranchScopedIds(supabase, 'suppliers', searchTerm, branchIds)
                ]);

                const pattern = buildOrIlikePattern(searchTerm);
                const wildcardPattern = buildOrIlikePattern(searchTerm, { wildcard: true });
                const orFilters = [];
                const extraInFilters = [];

                if (isPositiveIntegerSearch(searchTerm)) {
                    orFilters.push(`numero_orden.eq.${Number(searchTerm)}`);
                }

                orFilters.push(
                    `codigo.ilike.${pattern}`,
                    `concepto.ilike.${wildcardPattern}`,
                    `observaciones.ilike.${wildcardPattern}`,
                    `metodo_pago.ilike.${wildcardPattern}`
                );

                addIdInFilter(orFilters, extraInFilters, 'cliente_id', clienteMatches);
                addIdInFilter(orFilters, extraInFilters, 'proveedor_id', proveedorMatches);

                const searchResult = await fetchUnionSearch({
                    supabase,
                    table: 'movimientos_almacen',
                    selectString: selectFields,
                    detailRelation: {
                        table: 'movimiento_almacen_producto',
                        column: 'producto_almacen_id'
                    },
                    applyBaseFilters,
                    orderBy: 'fecha',
                    ascending,
                    page,
                    limit,
                    orFilters,
                    extraInFilters,
                    productIds
                });

                if (searchResult.error) {
                    return { success: false, message: 'Error al obtener movimientos', error: searchResult.error };
                }

                movimientos = searchResult.data;
                totalCount = searchResult.total;
                hasNextPage = searchResult.hasNextPage;
            } else {
                const query = applyBaseFilters(
                    supabase
                        .from('movimientos_almacen')
                        .select(selectFields, { count: 'estimated' })
                )
                    .order('fecha', { ascending })
                    .order('id', { ascending: false })
                    .range(offset, offset + limit - 1);

                const { data, error, count } = await query;

                if (error) {
                    return { success: false, message: 'Error al obtener movimientos', error };
                }

                movimientos = data || [];
                totalCount = count || 0;
                hasNextPage = totalCount > offset + limit;
            }

            if (!movimientos || movimientos.length === 0) {
                return {
                    success: true,
                    data: [],
                    pagination: {
                        total: totalCount,
                        page,
                        limit,
                        hasNextPage: false
                    }
                };
            }

            const movimientosMapeados = movimientos.map(mov => {
                const user = mov.user ? { id: mov.user.id, name: `${mov.user.first_name || ''} ${mov.user.last_name || ''}`.trim() } : null;
                const personal = mov.personal ? { id: mov.personal.id, name: `${mov.personal.first_name || ''} ${mov.personal.last_name || ''}`.trim() } : null;

                return {
                    ...mov,
                    user,
                    personal,
                    total: (mov.total !== undefined && mov.total !== null) ? (parseFloat(mov.total) || 0) : 0
                };
            });

            return {
                success: true,
                data: movimientosMapeados,
                pagination: {
                    total: totalCount,
                    page,
                    limit,
                    hasNextPage
                }
            };

        } catch (error) {
            console.error('Error en MovimientosAlmacen.getAll:', error);
            return { success: false, message: 'Error interno del servidor', error };
        }
    }
    // Obtener todos los movimientos sin límite (Optimizado para reportes/balance)
    static async getAllSinLimite(sucuId, tipo = null, filtroFecha = null, estado = null) {
        try {
            let query = supabase
                .from('movimientos_almacen')
                .select('id, fecha, metodo_pago, total, type, estado')
                .eq('sucu_id', sucuId);

            if (tipo) query = query.eq('type', tipo);
            if (estado) {
                query = query.eq('estado', estado);
            } else {
                query = query.neq('estado', 'anulado');
            }

            query = aplicarFiltroFecha(query, 'fecha', filtroFecha);
            query = query.order('fecha', { ascending: false });

            const { data: movimientos, error } = await query;
            if (error) return { success: false, message: 'Error al obtener movimientos sin limite', error };
            if (!movimientos || movimientos.length === 0) return { success: true, data: [] };

            const resultadoOptimizado = movimientos.map(mov => {
                let totalVal = mov.total;
                if (typeof totalVal === 'string') {
                    totalVal = parseFloat(totalVal.replace(',', '.')) || 0;
                } else {
                    totalVal = parseFloat(totalVal) || 0;
                }
                return {
                    id: mov.id,
                    fecha: mov.fecha,
                    metodo_pago: mov.metodo_pago,
                    total: totalVal,
                    type: mov.type,
                    estado: mov.estado
                };
            });

            return { success: true, data: resultadoOptimizado };
        } catch (error) {
            console.error('Error en MovimientosAlmacen.getAllSinLimite:', error);
            return { success: false, message: 'Error interno del servidor', error };
        }
    }

    // Obtener movimientos sin límite para Ruta Comercial (solo campos necesarios y ubicación GPS)
    static async getAllSinLimiteRuta(sucuId, filtroFecha = null, tipo = 'salida', estado = null) {
        try {
            let query = supabase
                .from('movimientos_almacen')
                .select('id, total, concepto, codigo, ubicacion, cliente_id, fecha')
                .eq('sucu_id', sucuId)
                .eq('type', tipo || 'salida');

            if (estado) {
                query = query.eq('estado', estado);
            } else {
                query = query.neq('estado', 'anulado');
            }

            query = aplicarFiltroFecha(query, 'fecha', filtroFecha);
            query = query.order('fecha', { ascending: false });

            const { data: movimientos, error } = await query;
            if (error) return { success: false, message: 'Error al obtener movimientos de ruta sin limite', error };
            if (!movimientos || movimientos.length === 0) return { success: true, data: [] };

            const resultado = movimientos.map(mov => {
                let totalVal = mov.total;
                if (typeof totalVal === 'string') {
                    totalVal = parseFloat(totalVal.replace(',', '.')) || 0;
                } else {
                    totalVal = parseFloat(totalVal) || 0;
                }
                return {
                    id: mov.id,
                    total: totalVal,
                    concepto: mov.concepto || null,
                    codigo: mov.codigo || null,
                    ubicacion: mov.ubicacion || null,
                    cliente_id: mov.cliente_id || null,
                    fecha: mov.fecha || null
                };
            });

            return { success: true, data: resultado };
        } catch (error) {
            console.error('Error en MovimientosAlmacen.getAllSinLimiteRuta:', error);
            return { success: false, message: 'Error interno del servidor', error };
        }
    }

    // Obtener cantidad y total de ventas (salidas no anuladas) por mes del año actual
    // y el top 6 de categorías más vendidas en el mes actual
    static async getVentasAnuales(sucuId) {
        try {
            if (!sucuId) {
                return { success: false, message: 'El ID de la sucursal es requerido' };
            }

            const hoyBolivia = obtenerFechaBolivia(new Date());
            const mesActualStr = hoyBolivia.slice(5, 7);
            const movimientoIdsMesActual = [];

            const resumenAnual = await calcularResumenAnualPorMes({
                buildQuery: () => supabase
                    .from('movimientos_almacen')
                    .select('id, fecha, total')
                    .eq('sucu_id', sucuId)
                    .eq('type', 'salida')
                    .neq('estado', 'anulado'),
                campoFecha: 'fecha',
                campoValor: 'total',
                onRow: (row, fechaBase) => {
                    if (fechaBase.slice(5, 7) === mesActualStr && row.id) {
                        movimientoIdsMesActual.push(row.id);
                    }
                }
            });

            let totalProductosMesActual = 0;
            let top6Categorias = [];

            if (movimientoIdsMesActual.length > 0) {
                const cantidadesPorProducto = new Map();
                const chunkSize = 100;
                const pageSize = 1000;

                for (let i = 0; i < movimientoIdsMesActual.length; i += chunkSize) {
                    const chunk = movimientoIdsMesActual.slice(i, i + chunkSize);
                    let offset = 0;

                    while (true) {
                        const { data: detalles, error: detError } = await supabase
                            .from('movimiento_almacen_producto')
                            .select('producto_almacen_id, cantidad')
                            .in('movimiento_almacen_id', chunk)
                            .order('id', { ascending: true })
                            .range(offset, offset + pageSize - 1);

                        if (detError) {
                            return { success: false, message: 'Error al obtener detalles de ventas del mes', error: detError };
                        }

                        if (!detalles || detalles.length === 0) break;

                        for (const item of detalles) {
                            const cant = Number(item.cantidad) || 0;
                            totalProductosMesActual += cant;
                            if (item.producto_almacen_id) {
                                cantidadesPorProducto.set(
                                    item.producto_almacen_id,
                                    (cantidadesPorProducto.get(item.producto_almacen_id) || 0) + cant
                                );
                            }
                        }

                        if (detalles.length < pageSize) break;
                        offset += pageSize;
                    }
                }

                const productoIds = Array.from(cantidadesPorProducto.keys());
                if (productoIds.length > 0) {
                    const categoriasMap = new Map();
                    const prodChunkSize = 200;

                    for (let i = 0; i < productoIds.length; i += prodChunkSize) {
                        const prodChunk = productoIds.slice(i, i + prodChunkSize);
                        const { data: productosData, error: prodError } = await supabase
                            .from('products_almacen')
                            .select(`
                                id,
                                category_almacen:category_id (id, name),
                                producto_categoria (
                                    category_almacen:categoria_id (id, name)
                                )
                            `)
                            .in('id', prodChunk);

                        if (prodError) {
                            return { success: false, message: 'Error al obtener categorías de productos vendidos', error: prodError };
                        }

                        for (const prod of (productosData || [])) {
                            const cantProd = cantidadesPorProducto.get(prod.id) || 0;
                            if (cantProd <= 0) continue;

                            const catsUnicas = new Map();
                            if (Array.isArray(prod.producto_categoria) && prod.producto_categoria.length > 0) {
                                for (const pc of prod.producto_categoria) {
                                    if (pc.category_almacen?.id && pc.category_almacen?.name) {
                                        catsUnicas.set(pc.category_almacen.id, pc.category_almacen.name);
                                    }
                                }
                            } else if (prod.category_almacen?.id && prod.category_almacen?.name) {
                                catsUnicas.set(prod.category_almacen.id, prod.category_almacen.name);
                            }

                            for (const [catId, catNombre] of catsUnicas.entries()) {
                                const actual = categoriasMap.get(catId) || { nombre: catNombre, valor: 0 };
                                actual.valor += cantProd;
                                categoriasMap.set(catId, actual);
                            }
                        }
                    }

                    top6Categorias = Array.from(categoriasMap.values())
                        .sort((a, b) => (b.valor - a.valor) || a.nombre.localeCompare(b.nombre))
                        .slice(0, 6)
                        .map(cat => ({
                            nombre: cat.nombre,
                            valor: Math.round(cat.valor * 100) / 100
                        }));
                }
            }

            return {
                success: true,
                data: {
                    resumenAnual,
                    categoriasMesActual: {
                        totalProductos: Math.round(totalProductosMesActual * 100) / 100,
                        categorias: top6Categorias
                    }
                }
            };
        } catch (error) {
            console.error('Error en MovimientosAlmacen.getVentasAnuales:', error);
            return { success: false, message: 'Error interno del servidor', error };
        }
    }

    // Obtener los 10 productos más vendidos en un rango de fechas
    static async getTopProductosVendidos(sucuId, filtroFecha = null, estado = 'finalizado') {
        try {
            let query = supabase
                .from('movimientos_almacen')
                .select('id')
                .eq('sucu_id', sucuId)
                .eq('type', 'salida');

            if (estado) {
                query = query.eq('estado', estado);
            } else {
                query = query.neq('estado', 'anulado');
            }

            query = aplicarFiltroFecha(query, 'fecha', filtroFecha);

            const { data: movimientos, error: movError } = await query;
            if (movError) return { success: false, message: 'Error al obtener movimientos', error: movError };
            if (!movimientos || movimientos.length === 0) return { success: true, data: [] };

            const movimientoIds = movimientos.map(m => m.id);

            const chunkSize = 200;
            const chunks = [];
            for (let i = 0; i < movimientoIds.length; i += chunkSize) {
                chunks.push(movimientoIds.slice(i, i + chunkSize));
            }

            const chunkResults = await Promise.all(
                chunks.map(chunk =>
                    supabase
                        .from('movimiento_almacen_producto')
                        .select('producto_almacen_id, cantidad')
                        .in('movimiento_almacen_id', chunk)
                )
            );

            const cantidadesPorProducto = new Map();
            for (const { data: detalles, error: detError } of chunkResults) {
                if (detError) {
                    return { success: false, message: 'Error al obtener productos de movimientos', error: detError };
                }
                for (const item of (detalles || [])) {
                    const prodId = item.producto_almacen_id;
                    const cant = Number(item.cantidad) || 0;
                    cantidadesPorProducto.set(prodId, (cantidadesPorProducto.get(prodId) || 0) + cant);
                }
            }

            if (cantidadesPorProducto.size === 0) return { success: true, data: [] };

            const top10Entries = Array.from(cantidadesPorProducto.entries())
                .sort((a, b) => b[1] - a[1])
                .slice(0, 10);

            const top10Ids = top10Entries.map(([prodId]) => prodId);

            const { data: productosData, error: prodError } = await supabase
                .from('products_almacen')
                .select('id, name')
                .in('id', top10Ids);

            if (prodError) {
                return { success: false, message: 'Error al obtener información de productos', error: prodError };
            }

            const nombresMap = new Map((productosData || []).map(p => [p.id, p.name]));

            const resultado = top10Entries.map(([prodId, cantidad]) => ({
                id: prodId,
                name: nombresMap.get(prodId) || 'Producto desconocido',
                cantidad
            }));

            return { success: true, data: resultado };
        } catch (error) {
            console.error('Error en MovimientosAlmacen.getTopProductosVendidos:', error);
            return { success: false, message: 'Error interno del servidor', error };
        }
    }

    // Obtener los 10 clientes con mayor monto total de compra en un rango de fechas
    static async getTopClientesCompradores(sucuId, filtroFecha = null, estado = 'finalizado') {
        try {
            if (!sucuId) {
                return { success: false, message: 'El ID de la sucursal es requerido' };
            }

            const totalesPorCliente = new Map();
            const pageSize = 1000;
            let offset = 0;

            while (true) {
                let query = supabase
                    .from('movimientos_almacen')
                    .select('cliente_id, total')
                    .eq('sucu_id', sucuId)
                    .eq('type', 'salida')
                    .not('cliente_id', 'is', null);

                if (estado) {
                    query = query.eq('estado', estado);
                } else {
                    query = query.neq('estado', 'anulado');
                }

                query = aplicarFiltroFecha(query, 'fecha', filtroFecha);
                query = query.order('id', { ascending: true }).range(offset, offset + pageSize - 1);

                const { data: movimientos, error: movError } = await query;
                if (movError) {
                    return { success: false, message: 'Error al obtener movimientos de clientes', error: movError };
                }

                if (!movimientos || movimientos.length === 0) break;

                for (const mov of movimientos) {
                    const clienteId = mov.cliente_id;
                    if (!clienteId) continue;

                    let totalVal = mov.total;
                    if (typeof totalVal === 'string') {
                        totalVal = parseFloat(totalVal.replace(',', '.')) || 0;
                    } else {
                        totalVal = parseFloat(totalVal) || 0;
                    }

                    const actual = totalesPorCliente.get(clienteId) || { total: 0, compras: 0 };
                    actual.total += totalVal;
                    actual.compras += 1;
                    totalesPorCliente.set(clienteId, actual);
                }

                if (movimientos.length < pageSize) break;
                offset += pageSize;
            }

            if (totalesPorCliente.size === 0) return { success: true, data: [] };

            const top10Entries = Array.from(totalesPorCliente.entries())
                .sort((a, b) => b[1].total - a[1].total)
                .slice(0, 10);

            const top10Ids = top10Entries.map(([clienteId]) => clienteId);

            const { data: clientesData, error: clientError } = await supabase
                .from('clients')
                .select('id, name')
                .in('id', top10Ids);

            if (clientError) {
                return { success: false, message: 'Error al obtener información de clientes', error: clientError };
            }

            const nombresMap = new Map((clientesData || []).map(c => [c.id, c.name]));

            const resultado = top10Entries.map(([clienteId, info]) => ({
                id: clienteId,
                name: nombresMap.get(clienteId) || 'Cliente desconocido',
                total: Math.round(info.total * 100) / 100,
                compras: info.compras
            }));

            return { success: true, data: resultado };
        } catch (error) {
            console.error('Error en MovimientosAlmacen.getTopClientesCompradores:', error);
            return { success: false, message: 'Error interno del servidor', error };
        }
    }

    // Obtener solo totales (general y por método de pago) para Balance
    static async getResumenBalance(sucuId, tipo = 'salida', filtroFecha = null, estado = 'finalizado') {
        try {
            if (!sucuId) {
                return { success: false, message: 'El ID de la sucursal es requerido' };
            }

            const data = await sumarPorMetodoEnRango({
                buildQuery: () => {
                    let query = supabase
                        .from('movimientos_almacen')
                        .select('metodo_pago, total')
                        .eq('sucu_id', sucuId);

                    if (tipo) query = query.eq('type', tipo);
                    if (estado) {
                        query = query.eq('estado', estado);
                    } else {
                        query = query.neq('estado', 'anulado');
                    }
                    return query;
                },
                campoFecha: 'fecha',
                campoMetodo: 'metodo_pago',
                campoValor: 'total',
                filtroFecha
            });

            return { success: true, data };
        } catch (error) {
            console.error('Error en MovimientosAlmacen.getResumenBalance:', error);
            return { success: false, message: 'Error interno del servidor', error };
        }
    }

    // Obtener movimiento por ID con detalles
    static async getById(id) {
        try {
            const { data: movimiento, error: movimientoError } = await supabase
                .from('movimientos_almacen')
                .select(`
                    *,
                    cliente:clients(id, name, total_orders),
                    proveedor:suppliers(id, name),
                    precio:prices_types(id, name),
                    sucursal:sucu_id(id, name),
                    user:user_id(id, first_name, last_name),
                    personal:personal_id(id, first_name, last_name)
                `)
                .eq('id', id)
                .single();

            if (movimientoError) {
                return { success: false, message: 'Movimiento no encontrado', error: movimientoError };
            }

            // Hacer llamadas paralelas para los productos y relaciones
            const [
                { data: productos, error: productosError },
                { data: gastosAsociados },
                { data: pedidosAsociados },
                { data: deudasAsociadas }
            ] = await Promise.all([
                supabase
                    .from('movimiento_almacen_producto')
                    .select(`
                        *,
                        producto:producto_almacen_id(
                            id, 
                            name, 
                            description,
                            grup,
                            costo_produccion
                        )
                    `)
                    .eq('movimiento_almacen_id', id),
                supabase.from('gastos').select('id, movimiento_entrada_id').eq('movimiento_entrada_id', id),
                supabase.from('pedidos_almacen').select('id, codigo, numero_pedido, movimiento_entrada_id, movimiento_salida_id').or(`movimiento_entrada_id.eq.${id},movimiento_salida_id.eq.${id}`),
                supabase.from('deudas').select('id, movimiento_salida_id').eq('movimiento_salida_id', id)
            ]);

            if (productosError) {
                console.error('Error obteniendo productos del movimiento:', productosError);
            }

            // Formatear nombres de usuario y personal
            const user = movimiento.user ? {
                id: movimiento.user.id,
                name: `${movimiento.user.first_name || ''} ${movimiento.user.last_name || ''}`.trim()
            } : null;

            const personal = movimiento.personal ? {
                id: movimiento.personal.id,
                name: `${movimiento.personal.first_name || ''} ${movimiento.personal.last_name || ''}`.trim()
            } : null;

            // Procesar pedidos
            const tienePedidoRelacionado = !!(pedidosAsociados && pedidosAsociados.length > 0);
            let pedidosEntrada = [];
            let pedidosSalida = [];

            if (pedidosAsociados) {
                pedidosEntrada = pedidosAsociados.filter(p => p.movimiento_entrada_id === id);
                pedidosSalida = pedidosAsociados.filter(p => p.movimiento_salida_id === id);
            }

            return {
                success: true,
                data: {
                    ...movimiento,
                    productos: productos || [],
                    user,
                    personal,
                    gastos: gastosAsociados && gastosAsociados.length > 0 ? gastosAsociados : null,
                    pedidos_entrada: pedidosEntrada.length > 0 ? pedidosEntrada : null,
                    pedidos_salida: pedidosSalida.length > 0 ? pedidosSalida : null,
                    deudas: deudasAsociadas && deudasAsociadas.length > 0 ? deudasAsociadas : null,
                    tiene_pedido_relacionado: tienePedidoRelacionado
                }
            };

        } catch (error) {
            console.error('Error en MovimientosAlmacen.getById:', error);
            return { success: false, message: 'Error interno del servidor', error };
        }
    }

    // Inserción de movimiento
    static async create(movimientoData) {
        try {
            const {
                user_id,
                personal_id,
                sucu_id,
                type,
                metodo_pago,
                cliente_id,
                proveedor_id,
                precio_id,
                productos,
                descuento,
                aumento,
                concepto,
                porcentaje,
                agrupado,
                restar_ingredientes,
                fecha,
                produccion_damabrava_id,
                observaciones,
                numero_orden,
                ubicacion,
                total
            } = movimientoData;

            const ubicacionFormateada = movimientosAlmacen._formatPoint(ubicacion);

            // Validación estricta para ventas (salidas): no permitir registrar movimiento sin ubicación GPS válida
            if (type === 'salida' && !ubicacionFormateada) {
                return {
                    success: false,
                    message: 'Error de ubicación: no es posible registrar la venta sin ubicación GPS. Activa tu ubicación para continuar.'
                };
            }

            let numeroOrdenFinal = null;

            if (type === 'salida' && cliente_id) {
                const { data: cliente } = await supabase
                    .from('clients')
                    .select('name, total_orders, location')
                    .eq('id', cliente_id)
                    .single();

                if (!cliente) {
                    return {
                        success: false,
                        message: 'El cliente seleccionado no existe.'
                    };
                }

                if (!movimientosAlmacen._formatPoint(cliente.location)) {
                    return {
                        success: false,
                        message: 'Error de ubicación: el cliente seleccionado no tiene ubicación GPS registrada. Activa tu ubicación para continuar.'
                    };
                }

                numeroOrdenFinal = (cliente.total_orders || 0) + 1;
                await supabase.from('clients').update({ total_orders: numeroOrdenFinal }).eq('id', cliente_id);
            }

            const prefix = type === 'entrada' ? 'MAE-' : 'MAV-';
            const genAlfanumerico = () => {
                const letras = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
                const nums = '0123456789';
                const l = () => letras[Math.floor(Math.random() * letras.length)];
                const n = () => nums[Math.floor(Math.random() * nums.length)];
                return `${l()}${l()}${n()}${n()}${n()}`;
            };
            const codigoMovimiento = `${prefix}${genAlfanumerico()}`;

            let fechaMovimientoISO = new Date().toISOString();
            if (fecha) {
                if (typeof fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
                    fechaMovimientoISO = new Date(fecha + 'T12:00:00Z').toISOString();
                } else {
                    const parsed = new Date(fecha);
                    if (!isNaN(parsed.getTime())) {
                        fechaMovimientoISO = parsed.toISOString();
                    }
                }
            }

            const insertData = {
                sucu_id,
                type,
                metodo_pago: metodo_pago || null,
                cliente_id: cliente_id || null,
                proveedor_id: proveedor_id || null,
                precio_id: precio_id || null,
                user_id: user_id || null,
                personal_id: personal_id || null,
                descuento: parseFloat(descuento) || 0,
                aumento: parseFloat(aumento) || 0,
                concepto: concepto || null,
                porcentaje: !!porcentaje,
                agrupado: !!agrupado,
                fecha: fechaMovimientoISO,
                estado: 'finalizado',
                numero_orden: numero_orden !== undefined && numero_orden !== null ? numero_orden : numeroOrdenFinal,
                codigo: codigoMovimiento,
                restar_ingredientes: !!restar_ingredientes,
                produccion_damabrava_id: produccion_damabrava_id || null,
                observaciones: observaciones || null,
                ubicacion: ubicacionFormateada,
                total: total !== undefined && total !== null ? (parseFloat(total) || 0) : 0
            };

            // 1. Insertar movimiento
            const { data: movimiento, error: movimientoError } = await supabase
                .from('movimientos_almacen')
                .insert(insertData)
                .select('id')
                .single();

            if (movimientoError) {
                console.error('❌ Supabase error en create:', JSON.stringify(movimientoError));
                console.error('❌ insertData:', JSON.stringify(insertData));
                return { success: false, message: 'Error al crear el movimiento', error: movimientoError, detail: movimientoError?.message };
            }

            // 2. Insertar productos del movimiento
            const productosData = productos.map(producto => {
                const precio = Number(producto.precio) || 0;
                const cantidad = Number(producto.cantidad);
                return {
                    movimiento_almacen_id: movimiento.id,
                    producto_almacen_id: producto.id,
                    cantidad: cantidad,
                    precio_unitario: precio
                };
            });

            const { error: productosError } = await supabase
                .from('movimiento_almacen_producto')
                .insert(productosData);

            if (productosError) {
                await supabase.from('movimientos_almacen').delete().eq('id', movimiento.id);
                return { success: false, message: 'Error al crear detalles de productos', error: productosError };
            }

            // 3. Obtener stock actual de la sucursal para estos productos
            const productIds = productos.map(p => p.id);
            const { data: stocksActuales, error: errorStocks } = await supabase
                .from('productos_sucursal')
                .select('id, producto_id, stock')
                .eq('sucursal_id', sucu_id)
                .in('producto_id', productIds);

            if (errorStocks) {
                return { success: false, message: 'Error al obtener stocks para actualizar', error: errorStocks };
            }

            const stocksMap = new Map();
            stocksActuales.forEach(s => stocksMap.set(s.producto_id, s));

            // 4. Preparar upserts de stock
            const upserts = [];
            for (const producto of productos) {
                const stockActual = stocksMap.get(producto.id);
                const stockActualValue = stockActual ? Number(stockActual.stock) : 0;

                let nuevaCantidad;
                if (type === 'entrada') {
                    nuevaCantidad = stockActualValue + Number(producto.cantidad);
                } else {
                    nuevaCantidad = stockActualValue - Number(producto.cantidad);
                }

                upserts.push({
                    producto_id: producto.id,
                    sucursal_id: sucu_id,
                    stock: nuevaCantidad
                });
            }

            if (upserts.length > 0) {
                const { error: upsertError } = await supabase
                    .from('productos_sucursal')
                    .upsert(upserts, { onConflict: 'producto_id, sucursal_id' });

                if (upsertError) {
                    return { success: false, message: 'Error actualizando stocks', error: upsertError };
                }
            }

            // 5. Consumir ingredientes de la receta si corresponde
            if (type === 'entrada' && restar_ingredientes) {
                try {
                    const productoIds = productos.map(p => p.id);

                    // Una sola query para todas las recetas de todos los productos
                    const { data: todasLasRecetas, error: recetasError } = await supabase
                        .from('recetas')
                        .select(`
                            producto_almacen_id,
                            recetas_detalle (
                                id,
                                cantidad,
                                products_acopio:producto_acopio_id (
                                    id,
                                    name,
                                    quantity
                                )
                            )
                        `)
                        .in('producto_almacen_id', productoIds);

                    if (recetasError) throw new Error(recetasError.message);

                    const recetasPorProducto = new Map();
                    (todasLasRecetas || []).forEach(r => recetasPorProducto.set(r.producto_almacen_id, r));

                    const ingredientesParaRestar = [];
                    for (const producto of productos) {
                        const receta = recetasPorProducto.get(producto.id);
                        if (receta && receta.recetas_detalle && receta.recetas_detalle.length > 0) {
                            ingredientesParaRestar.push({
                                cantidad: Number(producto.cantidad),
                                ingredientes: receta.recetas_detalle
                            });
                        }
                    }

                    if (ingredientesParaRestar.length > 0) {
                        const resultadoBatch = await this.restarIngredientesBatch(ingredientesParaRestar, null);

                        if (!resultadoBatch.success) {
                            // Rollback: eliminar movimiento y revertir stock
                            await supabase.from('movimiento_almacen_producto').delete().eq('movimiento_almacen_id', movimiento.id);
                            await supabase.from('movimientos_almacen').delete().eq('id', movimiento.id);

                            // Revertir stock
                            const rollbackStocks = productos.map(producto => {
                                const stockActual = stocksMap.get(producto.id);
                                if (stockActual) {
                                    return supabase.from('productos_sucursal').update({ stock: Number(stockActual.stock) }).eq('id', stockActual.id);
                                } else {
                                    return supabase.from('productos_sucursal').delete().eq('producto_id', producto.id).eq('sucursal_id', sucu_id);
                                }
                            });
                            await Promise.all(rollbackStocks);

                            return { success: false, message: resultadoBatch.message };
                        }
                    }
                } catch (errorReceta) {
                    // Rollback: eliminar movimiento y revertir stock
                    await supabase.from('movimiento_almacen_producto').delete().eq('movimiento_almacen_id', movimiento.id);
                    await supabase.from('movimientos_almacen').delete().eq('id', movimiento.id);

                    const rollbackStocks = productos.map(producto => {
                        const stockActual = stocksMap.get(producto.id);
                        if (stockActual) {
                            return supabase.from('productos_sucursal').update({ stock: Number(stockActual.stock) }).eq('id', stockActual.id);
                        } else {
                            return supabase.from('productos_sucursal').delete().eq('producto_id', producto.id).eq('sucursal_id', sucu_id);
                        }
                    });
                    await Promise.all(rollbackStocks);

                    return { success: false, message: 'Error al consumir receta: ' + errorReceta.message };
                }
            }

            return await movimientosAlmacen.getById(movimiento.id);
        } catch (error) {
            console.error('Error en MovimientosAlmacen.create:', error);
            return { success: false, message: 'Error interno del servidor', error };
        }
    }

    // Eliminar un movimiento
    static async delete(movimientoId) {
        try {
            // Verificar que el movimiento existe
            const { data: movimiento, error: movimientoError } = await supabase
                .from('movimientos_almacen')
                .select('id, estado, deuda_id')
                .eq('id', movimientoId)
                .maybeSingle();

            if (movimientoError) {
                console.error('Error obteniendo movimiento:', movimientoError);
                return { success: false, message: 'Movimiento no encontrado' };
            }

            if (!movimiento) {
                return { success: false, message: 'Movimiento no encontrado' };
            }

            // Verificar que esté anulado
            if (movimiento.estado !== 'anulado') {
                return { success: false, message: 'Solo se pueden eliminar movimientos anulados' };
            }

            // Eliminar deudas asociadas primero
            try {
                const { data: deudasRelacionadas } = await supabase
                    .from('deudas')
                    .select('id')
                    .eq('movimiento_salida_id', movimientoId);

                if (deudasRelacionadas && deudasRelacionadas.length > 0) {
                    for (const d of deudasRelacionadas) {
                        await supabase.from('deuda_pagos_parciales').delete().eq('deuda_id', d.id);
                        await deudas.delete(d.id);
                    }
                }
            } catch (e) {
                console.warn('⚠️ [ELIMINAR] Error eliminando deudas asociadas al movimiento:', e.message);
                // Continuar con la eliminación del movimiento
            }

            // Usar función RPC para eliminación atómica
            try {
                const { error: rpcError } = await supabase.rpc('eliminar_movimiento_atomico', {
                    movimiento_id: movimientoId
                });

                if (rpcError) {
                    throw rpcError;
                }
            } catch (rpcError) {
                console.warn('RPC eliminar_movimiento_atomico no disponible, usando método tradicional:', rpcError.message);

                // Fallback: método tradicional
                const { error: productosError } = await supabase
                    .from('movimiento_almacen_producto')
                    .delete()
                    .eq('movimiento_almacen_id', movimientoId);

                if (productosError) {
                    console.error('Error eliminando productos del movimiento:', productosError);
                    return { success: false, message: 'Error al eliminar los productos del movimiento' };
                }

                const { error: deleteError } = await supabase
                    .from('movimientos_almacen')
                    .delete()
                    .eq('id', movimientoId);

                if (deleteError) {
                    console.error('Error eliminando movimiento:', deleteError);
                    return { success: false, message: 'Error al eliminar el movimiento' };
                }
            }

            return {
                success: true,
                message: 'Movimiento eliminado correctamente'
            };

        } catch (error) {
            console.error('Error en eliminar movimiento:', error);
            return { success: false, message: 'Error interno del servidor' };
        }
    }

    // Anular un movimiento revirtiendo stock
    static async anular(movimientoId) {
        try {
            // Obtener el movimiento
            const { data: movimiento, error: movimientoError } = await supabase
                .from('movimientos_almacen')
                .select('id, sucu_id, type, estado, cliente_id, proveedor_id, restar_ingredientes, produccion_damabrava_id')
                .eq('id', movimientoId)
                .maybeSingle();

            if (movimientoError) {
                return { success: false, message: 'Movimiento no encontrado' };
            }

            if (!movimiento) {
                return { success: false, message: 'Movimiento no encontrado' };
            }

            if (movimiento.estado === 'anulado') {
                return { success: false, message: 'El movimiento ya está anulado' };
            }

            // Actualizar a estado anulado y limpiar la referencia
            const { error: updateError } = await supabase
                .from('movimientos_almacen')
                .update({ estado: 'anulado', produccion_damabrava_id: null })
                .eq('id', movimientoId);

            if (updateError) {
                return { success: false, message: 'Error al actualizar el estado del movimiento' };
            }

            // Obtener productos del movimiento
            const { data: productos, error: productosError } = await supabase
                .from('movimiento_almacen_producto')
                .select('cantidad, producto_almacen_id')
                .eq('movimiento_almacen_id', movimientoId);

            if (productosError || !productos || productos.length === 0) {
                return { success: true, message: 'Movimiento anulado correctamente (sin productos)' };
            }

            // Si el movimiento tiene produccion_damabrava_id, manejar la anulación especial
            if (movimiento.produccion_damabrava_id) {
                const { data: registroProduccion, error: registroError } = await supabase
                    .from('registros_produccion_damabrava')
                    .select('id, estado, cantidad_ingresada, cantidad_verificada')
                    .eq('id', movimiento.produccion_damabrava_id)
                    .single();

                if (registroError) {
                    console.error('Error obteniendo registro de producción en anular:', registroError);
                    return { success: false, message: 'Error al obtener el registro de producción relacionado' };
                }

                if (registroProduccion) {
                    const cantidadTotalMovimiento = productos.reduce((total, producto) => {
                        return total + parseFloat(producto.cantidad);
                    }, 0);

                    const nuevaCantidadIngresada = Math.max(0, (registroProduccion.cantidad_ingresada || 0) - cantidadTotalMovimiento);

                    let nuevoEstado = registroProduccion.estado;
                    if (registroProduccion.estado === 'Ingresado' && nuevaCantidadIngresada < registroProduccion.cantidad_verificada) {
                        nuevoEstado = 'verificado';
                    }

                    const { error: updateRegistroError } = await supabase
                        .from('registros_produccion_damabrava')
                        .update({
                            cantidad_ingresada: nuevaCantidadIngresada,
                            estado: nuevoEstado
                        })
                        .eq('id', movimiento.produccion_damabrava_id);

                    if (updateRegistroError) {
                        console.error('Error actualizando registro de producción en anular:', updateRegistroError);
                        return { success: false, message: 'Error al actualizar el registro de producción' };
                    }
                    console.log(`Registro de producción ${movimiento.produccion_damabrava_id} actualizado (anular): cantidad_ingresada=${nuevaCantidadIngresada}, estado=${nuevoEstado}`);
                }
            }

            // Revertir el stock en la sucursal de donde se hizo el movimiento
            const productIds = productos.map(p => p.producto_almacen_id);
            const { data: stocksActuales, error: errorStocks } = await supabase
                .from('productos_sucursal')
                .select('id, producto_id, stock')
                .eq('sucursal_id', movimiento.sucu_id)
                .in('producto_id', productIds);

            if (errorStocks) {
                return { success: false, message: 'Error al obtener stocks para revertir', error: errorStocks };
            }

            const stocksMap = new Map();
            stocksActuales.forEach(s => stocksMap.set(s.producto_id, s));

            const upserts = [];
            for (const producto of productos) {
                const stockActual = stocksMap.get(producto.producto_almacen_id);
                const stockActualValue = stockActual ? Number(stockActual.stock) : 0;

                let nuevaCantidad;
                if (movimiento.type === 'entrada') {
                    // Si era entrada y anulamos, restamos
                    nuevaCantidad = stockActualValue - Number(producto.cantidad);
                } else {
                    // Si era salida y anulamos, sumamos
                    nuevaCantidad = stockActualValue + Number(producto.cantidad);
                }

                upserts.push({
                    producto_id: producto.producto_almacen_id,
                    sucursal_id: movimiento.sucu_id,
                    stock: nuevaCantidad
                });
            }

            if (upserts.length > 0) {
                const { error: upsertError } = await supabase.from('productos_sucursal').upsert(upserts, { onConflict: 'producto_id, sucursal_id' });
                if (upsertError) {
                    return { success: false, message: 'Error al revertir stock de los productos' };
                }
            }

            // Si es entrada y consumió ingredientes, devolverlos
            if (movimiento.type === 'entrada' && movimiento.restar_ingredientes) {
                const productIdsConReceta = productos.map(p => p.producto_almacen_id);
                const { data: productosConReceta, error: errorRecetas } = await supabase
                    .from('products_almacen')
                    .select('id, recetas!left(id, recetas_detalle(cantidad, products_acopio(id, name, quantity)))')
                    .in('id', productIdsConReceta);

                if (!errorRecetas && productosConReceta) {
                    const productosMap = new Map();
                    productosConReceta.forEach(p => productosMap.set(p.id, p));

                    const ingredientesParaDevolver = [];
                    for (const producto of productos) {
                        const prodData = productosMap.get(producto.producto_almacen_id);
                        if (prodData && prodData.recetas && prodData.recetas.length > 0) {
                            const receta = prodData.recetas[0];
                            if (receta.recetas_detalle && receta.recetas_detalle.length > 0) {
                                ingredientesParaDevolver.push({
                                    cantidad: Number(producto.cantidad),
                                    ingredientes: receta.recetas_detalle
                                });
                            }
                        }
                    }

                    if (ingredientesParaDevolver.length > 0) {
                        await this.devolverIngredientesBatch(ingredientesParaDevolver, null);
                    }
                }
            }

            // Restar 1 al total_orders del cliente si existe
            if (movimiento.cliente_id) {
                const { data: cliente } = await supabase
                    .from('clients')
                    .select('total_orders')
                    .eq('id', movimiento.cliente_id)
                    .single();
                if (cliente) {
                    const nuevoTotal = Math.max(0, (cliente.total_orders || 0) - 1);
                    await supabase.from('clients').update({ total_orders: nuevoTotal }).eq('id', movimiento.cliente_id);
                }
            }

            return { success: true, message: 'Movimiento anulado correctamente' };
        } catch (error) {
            console.error('Error en anular:', error);
            return { success: false, message: 'Error interno en anular', error };
        }
    }

    static _formatPoint(loc) {
        if (!loc) return null;
        if (typeof loc === 'object') {
            const lat = Number(loc.x ?? loc.lat);
            const lng = Number(loc.y ?? loc.lng);
            if (
                (loc.x !== undefined || loc.lat !== undefined) &&
                (loc.y !== undefined || loc.lng !== undefined) &&
                !Number.isNaN(lat) &&
                !Number.isNaN(lng) &&
                (lat !== 0 || lng !== 0)
            ) {
                return `(${lat},${lng})`;
            }
            return null;
        }
        const raw = String(loc).trim();
        if (!raw || raw === 'null' || raw === 'undefined') return null;
        const clean = raw.replace(/[()]/g, '');
        const parts = clean.split(',').map((p) => p.trim());
        if (parts.length === 2 && parts[0] !== '' && parts[1] !== '') {
            const lat = Number(parts[0]);
            const lng = Number(parts[1]);
            if (!Number.isNaN(lat) && !Number.isNaN(lng) && (lat !== 0 || lng !== 0)) {
                return `(${lat},${lng})`;
            }
        }
        return null;
    }

    // Actualizar método de pago, cliente, concepto y ubicación de un movimiento
    static async update(movimientoId, updateData = {}) {
        try {
            const { data: movimiento, error: movimientoError } = await supabase
                .from('movimientos_almacen')
                .select('id, estado')
                .eq('id', movimientoId)
                .maybeSingle();

            if (movimientoError || !movimiento) {
                return { success: false, message: 'Movimiento no encontrado' };
            }

            if (movimiento.estado === 'anulado') {
                return { success: false, message: 'No se puede editar un movimiento anulado' };
            }

            const { metodo_pago, cliente_id, concepto, ubicacion } = updateData;
            const dbData = {};

            if (metodo_pago !== undefined) {
                dbData.metodo_pago = metodo_pago && String(metodo_pago).trim() !== ''
                    ? String(metodo_pago).trim().toUpperCase()
                    : null;
            }

            if (cliente_id !== undefined) {
                dbData.cliente_id = cliente_id && String(cliente_id).trim() !== ''
                    ? String(cliente_id).trim()
                    : null;
            }

            if (concepto !== undefined) {
                dbData.concepto = concepto !== null && String(concepto).trim() !== ''
                    ? String(concepto).trim()
                    : null;
            }

            if (ubicacion !== undefined) {
                if (ubicacion === null || String(ubicacion).trim() === '') {
                    dbData.ubicacion = null;
                } else {
                    const ubicacionFormateada = movimientosAlmacen._formatPoint(ubicacion);
                    if (!ubicacionFormateada) {
                        return { success: false, message: 'Formato de ubicación no válido' };
                    }
                    dbData.ubicacion = ubicacionFormateada;
                }
            }

            if (Object.keys(dbData).length === 0) {
                return { success: false, message: 'No se enviaron campos válidos para actualizar' };
            }

            const { data, error } = await supabase
                .from('movimientos_almacen')
                .update(dbData)
                .eq('id', movimientoId)
                .select(`
                    id,
                    metodo_pago,
                    cliente_id,
                    concepto,
                    ubicacion,
                    cliente:clients(id, name, total_orders)
                `)
                .single();

            if (error) {
                return { success: false, message: 'Error al actualizar el movimiento', error };
            }

            return {
                success: true,
                message: 'Movimiento actualizado correctamente',
                data: {
                    id: data.id,
                    metodo_pago: data.metodo_pago,
                    cliente_id: data.cliente_id,
                    concepto: data.concepto,
                    ubicacion: data.ubicacion || null,
                    cliente: data.cliente || null
                }
            };
        } catch (error) {
            console.error('Error en MovimientosAlmacen.update:', error);
            return { success: false, message: 'Error interno del servidor', error };
        }
    }

    // Obtener movimientos por producción Damabrava (OPTIMIZADO - igual que getByCliente)
    static async getByProduccionDamabrava(produccionId, sucuId) {
        try {
            if (!produccionId) {
                throw new Error('ID de la producción es requerido');
            }

            if (!sucuId) {
                throw new Error('ID de la sucursal es requerido');
            }

            // Obtener movimientos de la producción con información básica
            const { data: movimientos, error } = await supabase
                .from('movimientos_almacen')
                .select(`
                    *,
                    cliente:clients(id, name, total_orders),
                    proveedor:suppliers(id, name),
                    precio:prices_types(id, name),
                    sucursal:sucu_id(id, name),
                    user:user_id(id, first_name, last_name),
                    personal:personal_id(id, first_name, last_name)
                `)
                .eq('produccion_damabrava_id', produccionId)
                .eq('sucu_id', sucuId)
                .order('fecha', { ascending: false });

            if (error) {
                console.error('Error obteniendo movimientos por producción Damabrava:', error);
                return { success: false, message: 'Error al obtener movimientos de la producción', error };
            }

            // Si no hay movimientos, retornar array vacío
            if (!movimientos || movimientos.length === 0) {
                return {
                    success: true,
                    data: []
                };
            }

            // Hidratación OPTIMIZADA: cargar productos en lotes separados para evitar límite de 1000 líneas
            const movimientoIds = movimientos.map(m => m.id);

            // 1) Primero obtener productos del movimiento SIN relaciones anidadas
            const productosByMovimiento = new Map();
            (movimientoIds || []).forEach(id => productosByMovimiento.set(id, []));

            // Dividir movimientoIds en lotes para evitar límite de Supabase
            const batchSize = 50;
            const productosMovimientoAll = [];

            for (let i = 0; i < movimientoIds.length; i += batchSize) {
                const batchIds = movimientoIds.slice(i, i + batchSize);

                const { data: productosBatch, error: productosError } = await supabase
                    .from('movimiento_almacen_producto')
                    .select(`
                        movimiento_almacen_id,
                        producto_almacen_id,
                        cantidad,
                        precio_unitario
                    `)
                    .in('movimiento_almacen_id', batchIds);

                if (productosError) {
                    console.error(`[MovAlmacenModel.getByProduccionDamabrava] Error obteniendo productos (lote ${Math.floor(i / batchSize) + 1}):`, productosError);
                } else if (productosBatch && Array.isArray(productosBatch)) {
                    productosMovimientoAll.push(...productosBatch);
                }
            }

            // 2) Obtener IDs únicos de productos para cargar sus datos
            const productoIds = [...new Set(productosMovimientoAll.map(p => p.producto_almacen_id))];

            // 3) Cargar productos de almacén en lotes pequeños
            const productosAlmacenMap = new Map();
            const productoBatchSize = 100;

            for (let i = 0; i < productoIds.length; i += productoBatchSize) {
                const batchProductIds = productoIds.slice(i, i + productoBatchSize);

                const { data: productosAlmacenBatch, error: productosAlmacenError } = await supabase
                    .from('products_almacen')
                    .select(`
                        id,
                        name,
                        description,
                        grup
                    `)
                    .in('id', batchProductIds);

                if (productosAlmacenError) {
                    console.error(`[MovAlmacenModel.getByProduccionDamabrava] Error obteniendo productos almacén (lote ${Math.floor(i / productoBatchSize) + 1}):`, productosAlmacenError);
                } else if (productosAlmacenBatch && Array.isArray(productosAlmacenBatch)) {
                    productosAlmacenBatch.forEach(prod => {
                        productosAlmacenMap.set(prod.id, prod);
                    });
                }
            }

            // 4) Combinar productos del movimiento con sus datos de almacén
            productosMovimientoAll.forEach(p => {
                if (p && p.movimiento_almacen_id) {
                    const productoAlmacen = productosAlmacenMap.get(p.producto_almacen_id);
                    const productoCompleto = {
                        ...p,
                        producto: productoAlmacen || null
                    };

                    const arr = productosByMovimiento.get(p.movimiento_almacen_id) || [];
                    arr.push(productoCompleto);
                    productosByMovimiento.set(p.movimiento_almacen_id, arr);
                }
            });

            // Armar respuesta final con productos incluidos
            const movimientosConProductos = movimientos.map(mov => {
                const user = mov.user ? { id: mov.user.id, name: `${mov.user.first_name || ''} ${mov.user.last_name || ''}`.trim() } : null;
                const personal = mov.personal ? { id: mov.personal.id, name: `${mov.personal.first_name || ''} ${mov.personal.last_name || ''}`.trim() } : null;

                return {
                    ...mov,
                    productos: productosByMovimiento.get(mov.id) || [],
                    user,
                    personal
                };
            });

            return {
                success: true,
                data: movimientosConProductos
            };

        } catch (error) {
            console.error('Error en movimientosAlmacen.getByProduccionDamabrava:', error);
            return { success: false, message: 'Error interno del servidor', error };
        }
    }

    // Obtener relaciones de un movimiento
    static async getRelations(id, sucu_id) {
        try {
            const [
                { data: productos, error: productosError },
                gastosRes,
                pedidosEntradaRes,
                pedidosSalidaRes,
                deudasRes
            ] = await Promise.all([
                supabase
                    .from('movimiento_almacen_producto')
                    .select(`
                        *,
                        producto:producto_almacen_id(
                            id, 
                            name, 
                            description,
                            grup,
                            costo_produccion
                        )
                    `)
                    .eq('movimiento_almacen_id', id),
                supabase
                    .from('gastos')
                    .select('id, movimiento_entrada_id')
                    .eq('movimiento_entrada_id', id)
                    .limit(1),
                supabase
                    .from('pedidos_almacen')
                    .select('id, codigo, numero_pedido, movimiento_entrada_id, movimiento_salida_id')
                    .eq('movimiento_entrada_id', id)
                    .limit(1),
                supabase
                    .from('pedidos_almacen')
                    .select('id, codigo, numero_pedido, movimiento_entrada_id, movimiento_salida_id')
                    .eq('movimiento_salida_id', id)
                    .limit(1),
                supabase
                    .from('deudas')
                    .select('id, movimiento_salida_id')
                    .eq('movimiento_salida_id', id)
                    .limit(1)
            ]);

            let productosConStock = productos || [];

            // Si hay sucu_id, cargar el stock optimizadamente
            if (sucu_id && productosConStock.length > 0) {
                const productIds = productosConStock.map(p => p.producto?.id).filter(Boolean);
                let stocksMap = new Map();

                if (productIds.length > 0) {
                    const { data: stocksActuales } = await supabase
                        .from('productos_sucursal')
                        .select('producto_id, stock')
                        .eq('sucursal_id', sucu_id)
                        .in('producto_id', productIds);

                    if (stocksActuales) {
                        stocksActuales.forEach(s => stocksMap.set(s.producto_id, s.stock));
                    }
                }

                productosConStock = productosConStock.map(productoMovimiento => ({
                    ...productoMovimiento,
                    producto: {
                        ...productoMovimiento.producto,
                        stock: stocksMap.get(productoMovimiento.producto.id) || 0
                    }
                }));
            }

            const gastos = gastosRes.data || [];
            const pEntrada = pedidosEntradaRes.data || [];
            const pSalida = pedidosSalidaRes.data || [];
            const deudas = deudasRes.data || [];

            return {
                success: true,
                data: {
                    productos: productosConStock,
                    gastos: gastos.length > 0 ? gastos : null,
                    pedidos_entrada: pEntrada.length > 0 ? pEntrada : null,
                    pedidos_salida: pSalida.length > 0 ? pSalida : null,
                    deudas: deudas.length > 0 ? deudas : null
                }
            };
        } catch (error) {
            console.error('Error in getRelations:', error);
            return {
                success: false,
                message: error.message || 'Error fetching relations'
            };
        }
    }

    // Método para restar ingredientes del stock cuando se hace una entrada con receta (Producción)
    static async restarIngredientesProduccion(productoPrincipal, cantidadEntrada, ingredientes, empresaId) {
        try {
            const ingredientesValidos = ingredientes.filter(i => i.products_acopio && i.products_acopio.id);

            if (ingredientesValidos.length === 0) {
                return { success: true, message: 'No hay ingredientes válidos para procesar' };
            }

            const ingredienteIds = ingredientesValidos.map(i => i.products_acopio.id);

            // Consulta bulk para obtener stocks actuales
            const { data: productosActuales, error: fetchError } = await supabase
                .from('products_acopio')
                .select('id, quantity')
                .in('id', ingredienteIds);

            if (fetchError) throw new Error('Error al obtener stocks de ingredientes');

            const stocksActuales = {};
            productosActuales.forEach(p => { stocksActuales[p.id] = p.quantity; });

            const actualizaciones = [];
            const ingredientesConStockInsuficiente = [];

            for (const ingrediente of ingredientesValidos) {
                const cantidadARestar = ingrediente.cantidad * cantidadEntrada;
                const cantidadActual = stocksActuales[ingrediente.products_acopio.id] || 0;
                const nuevaCantidad = cantidadActual - cantidadARestar;

                if (nuevaCantidad < 0) {
                    ingredientesConStockInsuficiente.push(ingrediente.products_acopio.name);
                    continue;
                }

                actualizaciones.push({ id: ingrediente.products_acopio.id, quantity: nuevaCantidad });
            }

            if (ingredientesConStockInsuficiente.length > 0) {
                return {
                    success: false,
                    message: 'No se puede completar la entrada. Algunos ingredientes de la receta no cuentan con stock suficiente en materia prima.'
                };
            }

            if (actualizaciones.length > 0) {
                // Intentar RPC atómica primero
                const { error: rpcError } = await supabase.rpc('update_acopio_stocks_batch', {
                    stock_updates: actualizaciones
                });

                if (rpcError) {
                    // Fallback: updates paralelos
                    const updateResults = await Promise.all(
                        actualizaciones.map(a =>
                            supabase.from('products_acopio').update({ quantity: a.quantity }).eq('id', a.id)
                        )
                    );
                    const errores = updateResults.filter(r => r.error);
                    if (errores.length > 0) throw new Error('Error al actualizar ingredientes');
                }
            }

            return {
                success: true,
                message: 'Ingredientes restados correctamente',
                actualizados: actualizaciones.length
            };
        } catch (error) {
            console.error('Error en restarIngredientesProduccion:', error);
            throw new Error('Error al restar ingredientes del stock');
        }
    }

    // Método batch para restar ingredientes de múltiples productos
    static async restarIngredientesBatch(ingredientesParaRestar, empresaId) {
        try {
            // Recopilar todos los ingredientes únicos de todos los productos
            const ingredientesMap = new Map(); // Para evitar duplicados

            for (const item of ingredientesParaRestar) {
                for (const ingrediente of item.ingredientes) {
                    if (ingrediente.products_acopio && ingrediente.products_acopio.id) {
                        const key = ingrediente.products_acopio.id;

                        if (ingredientesMap.has(key)) {
                            // Si ya existe, sumar las cantidades
                            ingredientesMap.get(key).cantidad += ingrediente.cantidad * item.cantidad;
                        } else {
                            // Si no existe, agregarlo
                            ingredientesMap.set(key, {
                                ...ingrediente,
                                cantidad: ingrediente.cantidad * item.cantidad
                            });
                        }
                    }
                }
            }

            // Convertir map a array
            const ingredientesUnicos = Array.from(ingredientesMap.values());

            if (ingredientesUnicos.length === 0) {
                return { success: true, message: 'No hay ingredientes para procesar' };
            }

            // Usar el método optimizado existente con los ingredientes consolidados
            return await this.restarIngredientesProduccion(
                null, // No necesitamos producto principal para batch
                1, // Ya multiplicamos las cantidades arriba
                ingredientesUnicos,
                empresaId
            );
        } catch (error) {
            console.error('Error en restarIngredientesBatch:', error);
            throw new Error('Error al procesar ingredientes en batch');
        }
    }

    // Método para devolver ingredientes (sumar al stock)
    static async devolverIngredientes(producto, cantidad, ingredientes, empresaId) {
        try {
            const ingredientesValidos = (ingredientes || []).filter(i => i.products_acopio && i.products_acopio.id);

            if (ingredientesValidos.length === 0) {
                return { success: true, message: 'No hay ingredientes válidos para procesar', ingredientesDevueltos: [] };
            }

            const ingredienteIds = ingredientesValidos.map(i => i.products_acopio.id);

            // Consulta bulk para obtener stocks actuales frescos
            const { data: productosActuales, error: fetchError } = await supabase
                .from('products_acopio')
                .select('id, quantity')
                .in('id', ingredienteIds);

            if (fetchError) throw new Error('Error al obtener stocks de ingredientes');

            const stocksActuales = {};
            (productosActuales || []).forEach(p => { stocksActuales[p.id] = Number(p.quantity) || 0; });

            const actualizaciones = [];
            const ingredientesDevueltos = [];

            for (const ingrediente of ingredientesValidos) {
                const cantidadADevolver = (Number(ingrediente.cantidad) || 0) * (Number(cantidad) || 0);
                const stockActual = stocksActuales[ingrediente.products_acopio.id] || 0;
                const nuevaCantidad = stockActual + cantidadADevolver;

                actualizaciones.push({ id: ingrediente.products_acopio.id, quantity: nuevaCantidad });
                ingredientesDevueltos.push({
                    nombre: ingrediente.products_acopio.name,
                    cantidad: cantidadADevolver
                });
            }

            if (actualizaciones.length > 0) {
                // Intentar RPC atómica primero
                const { error: rpcError } = await supabase.rpc('update_acopio_stocks_batch', {
                    stock_updates: actualizaciones
                });

                if (rpcError) {
                    // Fallback: updates paralelos
                    const updateResults = await Promise.all(
                        actualizaciones.map(a =>
                            supabase.from('products_acopio').update({ quantity: a.quantity }).eq('id', a.id)
                        )
                    );
                    const errores = updateResults.filter(r => r.error);
                    if (errores.length > 0) throw new Error('Error al actualizar stock de ingredientes al devolver');
                }
            }

            return {
                success: true,
                message: `Ingredientes devueltos correctamente: ${ingredientesDevueltos.length} ingredientes`,
                ingredientesDevueltos
            };
        } catch (error) {
            console.error('❌ [DEVOLVER INGREDIENTES] Error en devolverIngredientes:', error);
            return {
                success: false,
                message: 'Error interno al devolver ingredientes: ' + error.message
            };
        }
    }

    // Método batch para devolver ingredientes de múltiples productos
    static async devolverIngredientesBatch(ingredientesParaDevolver, empresaId) {
        try {
            const ingredientesMap = new Map();

            for (const item of ingredientesParaDevolver) {
                for (const ingrediente of (item.ingredientes || [])) {
                    if (ingrediente.products_acopio && ingrediente.products_acopio.id) {
                        const key = ingrediente.products_acopio.id;
                        const cant = (Number(ingrediente.cantidad) || 0) * (Number(item.cantidad) || 0);

                        if (ingredientesMap.has(key)) {
                            ingredientesMap.get(key).cantidad += cant;
                        } else {
                            ingredientesMap.set(key, {
                                ...ingrediente,
                                cantidad: cant
                            });
                        }
                    }
                }
            }

            const ingredientesUnicos = Array.from(ingredientesMap.values());

            if (ingredientesUnicos.length === 0) {
                return { success: true, message: 'No hay ingredientes para procesar', ingredientesDevueltos: [] };
            }

            return await this.devolverIngredientes(
                null,
                1,
                ingredientesUnicos,
                empresaId
            );
        } catch (error) {
            console.error('Error en devolverIngredientesBatch:', error);
            return {
                success: false,
                message: 'Error al procesar devolución de ingredientes en batch: ' + error.message
            };
        }
    }
}

module.exports = movimientosAlmacen;