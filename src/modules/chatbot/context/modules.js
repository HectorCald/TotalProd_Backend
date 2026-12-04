const MODULES_CONTEXT = [
  {
    id: 'home',
    title: 'Inicio',
    section: 'PRINCIPAL',
    route: '/home',
    description: 'Pantalla principal con resumen de ventas, gastos y deudas por fecha, además de resúmenes anuales de ventas, pedidos y gastos por mes.',
    filters: [
      { id: 'fecha', title: 'Rango de fechas', type: 'date_range', format: '{ inicio: "YYYY-MM-DD", fin: "YYYY-MM-DD" }' }
    ],
    methods: [
      {
        id: 'balance.resumenGeneral',
        name: 'Resumen general de ventas, gastos y deudas',
        description: 'Obtiene totales acumulados de ventas (desglosadas por método de pago: efectivo, qr, transferencia, credito), gastos y saldo pendiente de deudas de la sucursal en un rango de fechas.',
        acceptedFilters: ['fecha'],
        supportsDetail: false,
        returns: 'ventas {total, porMetodo}, gastos {total, porMetodo} y deudas {saldoTotal}'
      },
      {
        id: 'movimientosAlmacen.getVentasAnuales',
        name: 'Resumen anual de ventas',
        description: 'Obtiene el resumen mensual de ventas del año actual y distribución por categorías del mes en curso.',
        acceptedFilters: [],
        supportsDetail: false,
        returns: 'Ventas agrupadas por mes del año y resumen por categorías'
      },
      {
        id: 'pedidosAlmacen.getPedidosAnuales',
        name: 'Resumen anual de pedidos',
        description: 'Obtiene la cantidad y monto mensual de pedidos de almacén del año.',
        acceptedFilters: [],
        supportsDetail: false,
        returns: 'Pedidos de almacén agrupados por mes'
      },
      {
        id: 'gastos.getGastosAnuales',
        name: 'Resumen anual de gastos',
        description: 'Obtiene el resumen mensual de gastos del año.',
        acceptedFilters: [],
        supportsDetail: false,
        returns: 'Gastos agrupados por mes del año'
      }
    ]
  },
  {
    id: 'balance',
    title: 'Balance',
    section: 'PRINCIPAL',
    route: '/balance',
    description: 'Resumen financiero del negocio para consultar balances, ingresos (ventas), egresos (gastos), deudas pendientes, Top 10 mejores clientes compradores y Top 10 productos más vendidos.',
    filters: [
      { id: 'fecha', title: 'Rango de fechas', type: 'date_range', format: '{ inicio: "YYYY-MM-DD", fin: "YYYY-MM-DD" }' },
      { id: 'estado', title: 'Estado de movimientos para rankings', type: 'select', options: ['finalizado', 'anulado'] }
    ],
    methods: [
      {
        id: 'balance.resumenGeneral',
        name: 'Resumen financiero general',
        description: 'Obtiene totales de ventas y gastos (desglosados por método de pago: efectivo, qr, transferencia, tarjeta, credito) y el saldo pendiente de deudas de la sucursal filtrados opcionalmente por fecha.',
        acceptedFilters: ['fecha'],
        supportsDetail: false,
        returns: 'ventas {total, porMetodo}, gastos {total, porMetodo} y deudas {saldoTotal}'
      },
      {
        id: 'movimientosAlmacen.getTopClientesCompradores',
        name: 'Top 10 mejores clientes compradores',
        description: 'Obtiene el ranking de los 10 mejores clientes (quién compró más en almacén) con su nombre, monto total comprado en Bs. y cantidad de compras realizadas, filtrable por rango de fechas y estado.',
        acceptedFilters: ['fecha', 'estado'],
        supportsDetail: false,
        returns: 'top_clientes [{name, total, compras}] ordenado de mayor a menor monto total'
      },
      {
        id: 'movimientosAlmacen.getTopProductosVendidos',
        name: 'Top 10 productos más vendidos',
        description: 'Obtiene el ranking de los 10 productos más vendidos en almacén con su nombre y cantidad total vendida, filtrable por rango de fechas y estado.',
        acceptedFilters: ['fecha', 'estado'],
        supportsDetail: false,
        returns: 'top_productos [{name, cantidad}] ordenado de mayor a menor cantidad'
      }
    ]
  },
  {
    id: 'ruta-comercial',
    title: 'Ruta Comercial',
    section: 'PRINCIPAL',
    route: '/ruta-comercial',
    description: 'Planificación, visualización en mapa y seguimiento de rutas comerciales de visitas o entregas a clientes.',
    filters: [
      { id: 'search', title: 'Buscar cliente por nombre, teléfono o dirección', type: 'text' },
      { id: 'is_active', title: 'Estado', type: 'select', options: ['true', 'false'] }
    ],
    methods: [
      {
        id: 'clients.getAll',
        name: 'Consultar clientes y ubicaciones de ruta',
        description: 'Consulta clientes con su ubicación en mapa (coordenadas), dirección, pedidos y deuda pendiente si incluir_detalle=true.',
        acceptedFilters: ['search', 'is_active'],
        supportsDetail: true,
        returns: 'name, phone, description, description_location, location, total_orders, fee_porcentaje, is_active y saldo_pendiente_deuda si incluir_detalle=true'
      }
    ]
  },
  {
    id: 'recursos-humanos',
    title: 'Recursos Humanos',
    section: 'PRINCIPAL',
    route: '/recursos-humanos',
    description: 'Gestión del equipo de trabajo, empleados, cargos, permisos de acciones, módulos asignados y estructura organizacional.',
    submodules: [
      { id: 'personal', title: 'Personal', route: '/recursos-humanos/personal', description: 'Registro, edición, activación, consulta de empleados, sus permisos (crear, eliminar, editar, anular, reemplazar, info, sucursales, offline), cargo, módulos asignados y superior inmediato.' },
      { id: 'organigrama', title: 'Organigrama', route: '/recursos-humanos/organigrama', description: 'Visualización jerárquica de cargos, dependencias y estructura de reportes del personal.' }
    ],
    filters: [
      { id: 'search', title: 'Buscar por nombre, apellido, correo, sucursal o cargo', type: 'text' },
      { id: 'is_active', title: 'Estado', type: 'select', options: ['true', 'false'] }
    ],
    methods: [
      {
        id: 'personal.getAll',
        name: 'Consultar personal, permisos y módulos',
        description: 'Consulta empleados de la empresa filtrando por nombre/cargo/correo o estado activo/inactivo. Devuelve todos los datos reales del empleado incluyendo sus permisos (crear, eliminar, editar, anular, reemplazar, info, sucursales, offline) y los módulos/submódulos asignados a su cargo.',
        acceptedFilters: ['search', 'is_active'],
        supportsDetail: false,
        returns: 'nombre, email, phone, cargo, sucursal, superior_inmediato, is_active, created_at, permisos {crear, eliminar, editar, anular, reemplazar, info, sucursales, offline}, modulos_asignados [{modulo, accion}]'
      }
    ]
  },
  {
    id: 'almacen',
    title: 'Almacén General',
    section: 'INVENTARIO',
    route: '/almacen',
    description: 'Operaciones de inventario y comercialización de productos terminados en almacén.',
    submodules: [
      { id: 'almacen-salidas', title: 'Venta', route: '/almacen/salidas', description: 'Registrar ventas o salidas de productos desde el almacén general.' },
      { id: 'almacen-entradas', title: 'Nuevo Ingreso', route: '/almacen/entradas', description: 'Registrar ingresos o entradas de stock al almacén general.' },
      { id: 'almacen-pedidos', title: 'Nuevo Pedido', route: '/almacen/pedidos', description: 'Crear nuevos pedidos de productos de almacén.' },
      { id: 'almacen-cotizar', title: 'Nueva Cotización', route: '/almacen/cotizar', description: 'Generar nuevas cotizaciones de productos para clientes.' },
      { id: 'almacen-gestionar', title: 'Inventario', route: '/almacen/gestionar', description: 'Ver, crear, editar y controlar el stock, precios, recetas y catálogo de productos del almacén.' }
    ],
    filters: [
      { id: 'search', title: 'Buscar producto por nombre o código', type: 'text' },
      { id: 'sort_order', title: 'Ordenamiento', type: 'select', options: ['name_asc', 'name_desc', 'stock_desc', 'stock_asc', 'stock_gt_0'] },
      { id: 'category_name', title: 'Categoría de almacén', type: 'text' },
      { id: 'fecha', title: 'Rango de fechas (para top vendidos)', type: 'date_range', format: '{ inicio: "YYYY-MM-DD", fin: "YYYY-MM-DD" }' },
      { id: 'estado', title: 'Estado de ventas (para top vendidos)', type: 'select', options: ['finalizado', 'anulado'] }
    ],
    methods: [
      {
        id: 'productsAlmacen.getAll',
        name: 'Consultar inventario y recetas de almacén',
        description: 'Consulta productos de almacén (stock, precios, código de barras, agrupación, costo y su receta completa con insumos y cantidades) filtrando por nombre de producto, código de barras o ingrediente incluido en receta, ordenamiento o categoría.',
        acceptedFilters: ['search', 'sort_order', 'category_name'],
        supportsDetail: false,
        returns: 'name, description, codigo_barras, stock, stock_minimo, costo_produccion, grup, categorias, es_asociado, precios [{tipo, valor}], receta [{descripcion, ingredientes [{insumo, cantidad, unidad, cantidad_equivalente, stock_actual_insumo}]}] y totales'
      },
      {
        id: 'movimientosAlmacen.getTopProductosVendidos',
        name: 'Top 10 productos más vendidos',
        description: 'Obtiene los 10 productos más vendidos en almacén con cantidades vendidas, filtrable por rango de fechas y estado.',
        acceptedFilters: ['fecha', 'estado'],
        supportsDetail: false,
        returns: 'top_productos [{name, cantidad}]'
      }
    ]
  },
  {
    id: 'materia-prima',
    title: 'Materia Prima',
    section: 'INVENTARIO',
    route: '/materia-prima',
    description: 'Control de insumos, acopio y materiales usados para producción.',
    submodules: [
      { id: 'acopio-entradas', title: 'Nuevo Ingreso', route: '/materia-prima/entradas', description: 'Registrar ingresos o compras de materia prima e insumos.' },
      { id: 'acopio-salidas', title: 'Nueva Salida', route: '/materia-prima/salidas', description: 'Registrar salidas o consumo de materia prima.' },
      { id: 'acopio-pedidos', title: 'Nuevo Pedido', route: '/materia-prima/pedidos', description: 'Crear pedidos de abastecimiento de materia prima.' },
      { id: 'acopio-gestionar', title: 'Inventario', route: '/materia-prima/gestionar', description: 'Gestionar stock, catálogo, recetas y unidades de medida de materia prima.' }
    ],
    filters: [
      { id: 'search', title: 'Buscar insumo por nombre', type: 'text' },
      { id: 'sort_order', title: 'Ordenamiento', type: 'select', options: ['name_asc', 'name_desc', 'stock_desc', 'stock_asc'] },
      { id: 'category_name', title: 'Categoría de materia prima', type: 'text' }
    ],
    methods: [
      {
        id: 'productsAcopio.getAll',
        name: 'Consultar inventario y recetas de materia prima',
        description: 'Consulta materias primas/insumos (stock, stock mínimo, unidad de medida, categoría y su receta/fórmula interna completa con insumos y cantidades) filtrando por nombre del insumo, ingrediente de su receta, ordenamiento o categoría.',
        acceptedFilters: ['search', 'sort_order', 'category_name'],
        supportsDetail: false,
        returns: 'name, description, stock, stock_minimo, unidad, unidad_codigo, categoria, recetas [{descripcion, ingredientes [{insumo, cantidad, unidad, cantidad_equivalente, stock_actual_insumo}]}]'
      }
    ]
  },
  {
    id: 'movimientos',
    title: 'Movimientos',
    section: 'REGISTROS Y PEDIDOS',
    route: '/movimientos',
    description: 'Historial y seguimiento de entradas, salidas y ventas registradas.',
    submodules: [
      { id: 'movimientos-almacen', title: 'Almacén', route: '/movimientos/almacen', description: 'Historial de movimientos, ventas e ingresos de productos de almacén.' },
      { id: 'movimientos-acopio', title: 'Materia Prima', route: '/movimientos/acopio', description: 'Historial de entradas y salidas de materia prima.' }
    ],
    filters: [
      { id: 'tipo', title: 'Tipo de movimiento', type: 'select', options: ['entrada', 'salida', 'transferencia'] },
      { id: 'estado', title: 'Estado', type: 'select', options: ['finalizado', 'anulado'] },
      { id: 'cliente_nombre', title: 'Nombre del cliente', type: 'text' },
      { id: 'fecha', title: 'Rango de fechas', type: 'date_range', format: '{ inicio: "YYYY-MM-DD", fin: "YYYY-MM-DD" }' },
      { id: 'search', title: 'Buscar por producto, código de movimiento, número de orden, concepto, cliente o proveedor (en Materia Prima filtra por producto)', type: 'text' },
      { id: 'sort_order', title: 'Ordenamiento', type: 'select', options: ['fecha_desc', 'fecha_asc'] }
    ],
    methods: [
      {
        id: 'movimientosAlmacen.getAll',
        name: 'Consultar movimientos de almacén filtrados',
        description: 'Consulta movimientos de almacén filtrando por producto contenido, código de comprobante, número de orden, concepto, cliente o proveedor. Con incluir_detalle=true carga productos, deuda asociada (saldo/estado), gasto y pedido vinculado.',
        acceptedFilters: ['tipo', 'estado', 'cliente_nombre', 'fecha', 'search', 'sort_order'],
        supportsDetail: true,
        detailMethod: 'movimientosAlmacen.getById + deudas.getById + gastos.getById (productos, precios, deuda, gasto y pedido asociado)',
        returns: 'codigo (ej. MAV/MAE), type, estado, fecha, numero_orden, agrupado, concepto, observaciones, descuento, aumento, porcentaje, total, metodo_pago, tipo_precio, cliente, proveedor, sucursal, responsable y productos/deuda/gasto/pedido si incluir_detalle=true'
      },
      {
        id: 'movimientosAlmacen.getTopClientesCompradores',
        name: 'Top 10 mejores clientes compradores',
        description: 'Obtiene el ranking de los 10 mejores clientes con mayor monto de compra y cantidad de compras en almacén, filtrable por rango de fechas y estado.',
        acceptedFilters: ['fecha', 'estado'],
        supportsDetail: false,
        returns: 'top_clientes [{name, total, compras}]'
      },
      {
        id: 'movimientosAlmacen.getTopProductosVendidos',
        name: 'Top 10 productos vendidos',
        description: 'Obtiene los 10 productos más vendidos en almacén, filtrable por fecha y estado.',
        acceptedFilters: ['fecha', 'estado'],
        supportsDetail: false,
        returns: 'top_productos [{name, cantidad}]'
      },
      {
        id: 'movimientosAlmacen.getVentasAnuales',
        name: 'Resumen anual de ventas',
        description: 'Obtiene resumen mensual de ventas del año y categorías del mes actual.',
        acceptedFilters: [],
        supportsDetail: false,
        returns: 'Resumen anual por mes y categorías'
      },
      {
        id: 'movimientosAlmacen.getResumenBalance',
        name: 'Total de ventas de almacén',
        description: 'Calcula el total de ventas o entradas de almacén por método de pago en un rango de fechas.',
        acceptedFilters: ['tipo', 'estado', 'fecha'],
        supportsDetail: false,
        returns: 'Monto total y desglose por método de pago'
      },
      {
        id: 'movimientosAcopio.getAll',
        name: 'Consultar movimientos de materia prima filtrados',
        description: 'Consulta movimientos de materia prima filtrando por tipo, estado, fecha y producto ("search" filtra movimientos de ese producto). Con incluir_detalle=true carga gasto vinculado, pedido asociado e ingredientes consumidos si aplicó receta.',
        acceptedFilters: ['tipo', 'estado', 'fecha', 'search', 'sort_order'],
        supportsDetail: true,
        detailMethod: 'movimientosAcopio.getById + gastos/pedidos/consumos (gasto vinculado, pedido de acopio e ingredientes consumidos)',
        returns: 'codigo (ej. MAE/MAS), numero_orden, type, estado, fecha, producto, cantidad, unidad, total, metodo_pago, observaciones, proveedor, cliente, sucursal, responsable y detalles vinculados si incluir_detalle=true'
      }
    ]
  },
  {
    id: 'pedidos',
    title: 'Pedidos',
    section: 'REGISTROS Y PEDIDOS',
    route: '/pedidos',
    description: 'Gestión, seguimiento y estado de entrega o ingreso de pedidos.',
    submodules: [
      { id: 'pedidos-almacen', title: 'Almacén', route: '/pedidos/almacen', description: 'Lista y seguimiento de pedidos de productos de almacén.' },
      { id: 'pedidos-acopio', title: 'Materia Prima', route: '/pedidos/acopio', description: 'Lista y seguimiento de pedidos de materia prima.' }
    ],
    filters: [
      { id: 'estado', title: 'Estado del pedido', type: 'select', options: ['Pendiente', 'Entregado', 'Completado'] },
      { id: 'fecha', title: 'Rango de fechas', type: 'date_range', format: '{ inicio: "YYYY-MM-DD", fin: "YYYY-MM-DD" }' },
      { id: 'search', title: 'Buscar por producto, código o número en Almacén; en Materia Prima únicamente por producto', type: 'text' },
      { id: 'sort_order', title: 'Ordenamiento', type: 'select', options: ['fecha_desc', 'fecha_asc'] }
    ],
    methods: [
      {
        id: 'pedidosAlmacen.getAll',
        name: 'Consultar pedidos de almacén filtrados',
        description: 'Consulta pedidos de almacén filtrando por producto incluido, código, número de pedido, cliente o sucursal. Con incluir_detalle=true obtiene los productos del pedido y sus movimientos de salida/entrada vinculados.',
        acceptedFilters: ['estado', 'fecha', 'search', 'sort_order'],
        supportsDetail: true,
        detailMethod: 'pedidosAlmacen.getProductos + getById (productos solicitados y movimientos de salida/entrada vinculados)',
        returns: 'codigo, numero_pedido, estado, fecha, fecha_entregado, agrupado, tipo_precio, sucursal, sucursal_destino, observaciones, metodo_pago, total, cliente, responsable y productos/movimientos si incluir_detalle=true'
      },
      {
        id: 'pedidosAlmacen.getPedidosAnuales',
        name: 'Resumen anual de pedidos',
        description: 'Obtiene la cantidad y monto mensual de pedidos del año.',
        acceptedFilters: [],
        supportsDetail: false,
        returns: 'Pedidos agrupados por mes'
      },
      {
        id: 'pedidosAcopio.getAll',
        name: 'Consultar pedidos de materia prima filtrados',
        description: 'Consulta pedidos de materia prima filtrando por estado, fecha y búsqueda por producto ("search" busca por producto). Con incluir_detalle=true obtiene datos de entrega (peso, piezas), proveedor, pagos de compra/transporte y movimiento de ingreso vinculado.',
        acceptedFilters: ['estado', 'fecha', 'search', 'sort_order'],
        supportsDetail: true,
        detailMethod: 'pedidosAcopio.getById + gastos.getById + movimientosAcopio.getById (proveedor, pagos de compra/transporte y movimiento de ingreso)',
        returns: 'codigo, numero_pedido, estado, estado_entrega, fecha, fecha_entregado, producto, cantidad, tipo_medida, cantidad_entregada, sucursal, observaciones, responsable y detalle de entrega/pagos/movimiento si incluir_detalle=true'
      }
    ]
  },
  {
    id: 'conteos',
    title: 'Conteos',
    section: 'REGISTROS Y PEDIDOS',
    route: '/conteos',
    description: 'Realización y registro de conteos físicos o arqueos de inventario para cuadrar stock.',
    filters: [
      { id: 'tipo', title: 'Tipo de conteo', type: 'select', options: ['almacen', 'acopio'] },
      { id: 'fecha', title: 'Rango de fechas', type: 'date_range', format: '{ inicio: "YYYY-MM-DD", fin: "YYYY-MM-DD" }' },
      { id: 'search', title: 'Buscar por código u observaciones', type: 'text' }
    ],
    methods: [
      {
        id: 'conteos.getAll',
        name: 'Consultar conteos filtrados',
        description: 'Consulta conteos físicos filtrando por tipo (almacen o acopio), fecha y búsqueda. Por defecto trae cabecera; usar incluir_detalle=true si pregunta qué productos o diferencias tuvo el conteo.',
        acceptedFilters: ['tipo', 'fecha', 'search'],
        supportsDetail: true,
        detailMethod: 'conteos.getDetalles (obtiene productos contados, stock en sistema, físico y justificación por ID)',
        returns: 'codigo, tipo, fecha, observaciones, responsable y detalles si incluir_detalle=true'
      }
    ]
  },
  {
    id: 'cotizaciones',
    title: 'Cotizaciones',
    section: 'REGISTROS Y PEDIDOS',
    route: '/cotizaciones',
    description: 'Consulta, aprobación, seguimiento y cierre de cotizaciones emitidas a clientes.',
    filters: [
      { id: 'estado', title: 'Estado', type: 'select', options: ['pendiente', 'aprobada', 'completado', 'anulado'] },
      { id: 'cliente_nombre', title: 'Nombre del cliente', type: 'text' },
      { id: 'fecha', title: 'Rango de fechas', type: 'date_range', format: '{ inicio: "YYYY-MM-DD", fin: "YYYY-MM-DD" }' },
      { id: 'search', title: 'Buscar por producto, código, número de cotización o cliente', type: 'text' },
      { id: 'sort_order', title: 'Ordenamiento', type: 'select', options: ['fecha_desc', 'fecha_asc'] }
    ],
    methods: [
      {
        id: 'cotizaciones.getAll',
        name: 'Consultar cotizaciones filtradas',
        description: 'Consulta cotizaciones filtrando por producto contenido, código, número de cotización, estado, cliente o fecha. Con incluir_detalle=true obtiene los productos cotizados.',
        acceptedFilters: ['estado', 'cliente_nombre', 'fecha', 'search', 'sort_order'],
        supportsDetail: true,
        detailMethod: 'cotizaciones.getProductos (obtiene productos, cantidades y precio unitario por ID)',
        returns: 'codigo, numero_cotizacion, estado, fecha, fecha_vencimiento, observaciones, descuento, aumento, total, cliente, responsable y productos si incluir_detalle=true'
      }
    ]
  },
  {
    id: 'clientes',
    title: 'Clientes',
    section: 'GESTIÓN',
    route: '/clientes',
    description: 'Registro, listado, ubicación en mapa, tarifas, deuda acumulada, ranking de mejores clientes compradores y datos de contacto.',
    filters: [
      { id: 'is_active', title: 'Estado de cliente', type: 'select', options: ['true', 'false'] },
      { id: 'search', title: 'Buscar cliente por nombre, teléfono o descripción', type: 'text' },
      { id: 'sort_order', title: 'Ordenamiento de listado', type: 'select', options: ['asc', 'desc'] },
      { id: 'cliente_nombre', title: 'Nombre del cliente (para saldo de deuda)', type: 'text' },
      { id: 'fecha', title: 'Rango de fechas (para ranking de mejores clientes)', type: 'date_range', format: '{ inicio: "YYYY-MM-DD", fin: "YYYY-MM-DD" }' },
      { id: 'estado', title: 'Estado de venta (para ranking de mejores clientes)', type: 'select', options: ['finalizado', 'anulado'] }
    ],
    methods: [
      {
        id: 'clients.getAll',
        name: 'Consultar clientes filtrados',
        description: 'Consulta clientes filtrando por nombre/teléfono/descripción, estado activo/inactivo y orden alfabético. Con incluir_detalle=true incluye también el saldo pendiente total de deuda de cada cliente.',
        acceptedFilters: ['search', 'is_active', 'sort_order'],
        supportsDetail: true,
        detailMethod: 'deudas.getSaldoPendienteByCliente (calcula el saldo pendiente total de deudas del cliente)',
        returns: 'name, phone, description, description_location, location, total_orders, fee_porcentaje, is_active, created_at y saldo_pendiente_deuda si incluir_detalle=true'
      },
      {
        id: 'movimientosAlmacen.getTopClientesCompradores',
        name: 'Top 10 mejores clientes compradores',
        description: 'Obtiene el ranking de los 10 mejores clientes compradores en almacén con mayor monto comprado y cantidad de compras en un rango de fechas.',
        acceptedFilters: ['fecha', 'estado'],
        supportsDetail: false,
        returns: 'top_clientes [{name, total, compras}] ordenado de mayor a menor monto total'
      },
      {
        id: 'deudas.getSaldoPendienteByCliente',
        name: 'Saldo pendiente total de un cliente',
        description: 'Calcula el saldo pendiente total exacto de todas las deudas de un cliente específico por su nombre.',
        acceptedFilters: ['cliente_nombre'],
        supportsDetail: false,
        returns: 'cliente y saldo_pendiente_total'
      }
    ]
  },
  {
    id: 'proveedores',
    title: 'Proveedores',
    section: 'GESTIÓN',
    route: '/proveedores',
    description: 'Registro, listado, calificación y datos de contacto de proveedores.',
    filters: [
      { id: 'search', title: 'Buscar proveedor por nombre, teléfono o descripción', type: 'text' },
      { id: 'proveedor_nombre', title: 'Nombre del proveedor (para últimas compras)', type: 'text' }
    ],
    methods: [
      {
        id: 'proveedores.getAll',
        name: 'Consultar proveedores filtrados',
        description: 'Consulta proveedores filtrando por nombre, teléfono o descripción. Con incluir_detalle=true carga total de compras, cantidad de productos y últimas 5 compras de acopio.',
        acceptedFilters: ['search'],
        supportsDetail: true,
        detailMethod: 'gastos.getTotalByProveedor + proveedores.getCantidadProductosByProveedor + gastos.getUltimasComprasAcopioByProveedor',
        returns: 'name, phone, description, calification, created_at y compras/productos/fórmula si incluir_detalle=true'
      },
      {
        id: 'gastos.getUltimasComprasAcopioByProveedor',
        name: 'Últimas compras a un proveedor',
        description: 'Obtiene las últimas compras de materia prima y la cantidad total de compras registradas para un proveedor específico.',
        acceptedFilters: ['proveedor_nombre'],
        supportsDetail: false,
        returns: 'total_compras_registradas y ultimas_compras'
      }
    ]
  },
  {
    id: 'pagos',
    title: 'Pagos',
    section: 'FINANZAS',
    route: '/pagos',
    description: 'Registro y control de gastos y pagos realizados en la empresa o sucursal.',
    filters: [
      { id: 'metodo_pago', title: 'Método de pago', type: 'select', options: ['efectivo', 'transferencia', 'tarjeta', 'qr', 'credito'] },
      { id: 'proveedor_nombre', title: 'Nombre del proveedor', type: 'text' },
      { id: 'fecha', title: 'Rango de fechas', type: 'date_range', format: '{ inicio: "YYYY-MM-DD", fin: "YYYY-MM-DD" }' },
      { id: 'search', title: 'Buscar por concepto', type: 'text' },
      { id: 'sort_order', title: 'Ordenamiento', type: 'select', options: ['fecha_desc', 'fecha_asc'] }
    ],
    methods: [
      {
        id: 'gastos.getAll',
        name: 'Consultar gastos y pagos filtrados',
        description: 'Consulta gastos en SQL filtrando por método de pago, proveedor_nombre, fecha y concepto. Con incluir_detalle=true carga el origen vinculado (movimiento de entrada o pedido de materia prima).',
        acceptedFilters: ['metodo_pago', 'proveedor_nombre', 'fecha', 'search', 'sort_order'],
        supportsDetail: true,
        detailMethod: 'Resuelve movimiento_entrada, movimiento_acopio_entrada o pedido_acopio asociado',
        returns: 'concepto, monto, metodo_pago, fecha, proveedor, responsable, vinculado_pedido_acopio, monto_total_coincidencias y origen_vinculado si incluir_detalle=true'
      },
      {
        id: 'gastos.getResumenBalance',
        name: 'Total de gastos',
        description: 'Calcula el monto total de gastos de la sucursal en un rango de fechas.',
        acceptedFilters: ['fecha'],
        supportsDetail: false,
        returns: 'Total de gastos y desglose por método de pago'
      },
      {
        id: 'gastos.getGastosAnuales',
        name: 'Resumen anual de gastos',
        description: 'Obtiene los gastos mensuales del año.',
        acceptedFilters: [],
        supportsDetail: false,
        returns: 'Gastos agrupados por mes'
      }
    ]
  },
  {
    id: 'deudas',
    title: 'Deudas',
    section: 'FINANZAS',
    route: '/deudas',
    description: 'Control de cuentas por cobrar o por pagar, saldos pendientes y abonos de deudas.',
    filters: [
      { id: 'estado', title: 'Estado de deuda', type: 'select', options: ['pendiente', 'pagada', 'vencida'] },
      { id: 'cliente_nombre', title: 'Nombre del cliente', type: 'text' },
      { id: 'fecha', title: 'Rango de fechas', type: 'date_range', format: '{ inicio: "YYYY-MM-DD", fin: "YYYY-MM-DD" }' },
      { id: 'search', title: 'Buscar por concepto', type: 'text' },
      { id: 'sort_order', title: 'Ordenamiento', type: 'select', options: ['fecha_desc', 'fecha_asc'] }
    ],
    methods: [
      {
        id: 'deudas.getAll',
        name: 'Consultar deudas filtradas',
        description: 'Consulta deudas en SQL filtrando por estado, cliente_nombre, fecha y concepto. Con incluir_detalle=true obtiene el historial de pagos parciales/abonos y el movimiento de salida asociado si existe.',
        acceptedFilters: ['estado', 'cliente_nombre', 'fecha', 'search', 'sort_order'],
        supportsDetail: true,
        detailMethod: 'deudas.getPagosParciales + movimientosAlmacen.getById (abonos parciales y movimiento de venta origen)',
        returns: 'concepto, monto_total, saldo_pendiente, estado, fecha_deuda, fecha_vencimiento, cliente, sucursal_destino, responsable y pagos_parciales/movimiento_origen si incluir_detalle=true'
      },
      {
        id: 'deudas.getSaldoPendienteByCliente',
        name: 'Saldo pendiente total de un cliente',
        description: 'Calcula el saldo pendiente total exacto de todas las deudas de un cliente específico.',
        acceptedFilters: ['cliente_nombre'],
        supportsDetail: false,
        returns: 'Saldo pendiente total del cliente'
      },
      {
        id: 'deudas.getResumenBalance',
        name: 'Total de saldo pendiente de deudas',
        description: 'Calcula el saldo pendiente total acumulado en un rango de fechas.',
        acceptedFilters: ['fecha'],
        supportsDetail: false,
        returns: 'Saldo pendiente total'
      }
    ]
  },
  {
    id: 'Verificación',
    title: 'Verificación',
    section: 'DAMABRAVA',
    route: '/damabrava/verificacion',
    description: 'Revisión y verificación de registros de producción de Damabrava (todos los registros de producción de la empresa, por estado pendiente, verificado o Ingresado).',
    filters: [
      { id: 'estado', title: 'Estado', type: 'select', options: ['pendiente', 'verificado', 'Ingresado'] },
      { id: 'solo_ingresos_parciales', title: 'Solo registros verificados con ingresos parciales (ingresado mayor a 0 pero menor al verificado)', type: 'boolean', options: [true, false] },
      { id: 'search', title: 'Buscar por producto, responsable o lote', type: 'text' },
      { id: 'fecha', title: 'Rango de fechas', type: 'date_range', format: '{ inicio: "YYYY-MM-DD", fin: "YYYY-MM-DD" }' },
      { id: 'sort_order', title: 'Ordenamiento', type: 'select', options: ['fecha_desc', 'fecha_asc'] }
    ],
    methods: [
      {
        id: 'registrosProduccionDamabrava.getAll',
        name: 'Consultar registros de producción Damabrava',
        description: 'Consulta registros de producción Damabrava filtrando por estado (pendiente, verificado, Ingresado), solo_ingresos_parciales (cuando tienen parte ingresada pero no todo), búsqueda y fecha. Con incluir_detalle=true carga los movimientos de ingreso a almacén vinculados a cada registro.',
        acceptedFilters: ['estado', 'solo_ingresos_parciales', 'search', 'fecha', 'sort_order'],
        supportsDetail: true,
        returns: 'total_coincidencias, por_estado y registros con cantidad_verificada, cantidad_ingresada, pendiente_por_ingresar y movimientos_ingreso si incluir_detalle=true'
      }
    ]
  },
  {
    id: 'Mi Producción',
    title: 'Mi Producción',
    section: 'DAMABRAVA',
    route: '/damabrava/mi_produccion',
    description: 'Registro y seguimiento de la producción personal del usuario actual en Damabrava.',
    filters: [
      { id: 'estado', title: 'Estado', type: 'select', options: ['pendiente', 'verificado', 'Ingresado'] },
      { id: 'solo_ingresos_parciales', title: 'Solo registros verificados con ingresos parciales (ingresado mayor a 0 pero menor al verificado)', type: 'boolean', options: [true, false] },
      { id: 'search', title: 'Buscar por producto o lote', type: 'text' },
      { id: 'fecha', title: 'Rango de fechas', type: 'date_range', format: '{ inicio: "YYYY-MM-DD", fin: "YYYY-MM-DD" }' },
      { id: 'sort_order', title: 'Ordenamiento', type: 'select', options: ['fecha_desc', 'fecha_asc'] }
    ],
    methods: [
      {
        id: 'registrosProduccionDamabrava.getByUser',
        name: 'Consultar mi producción Damabrava',
        description: 'Consulta los registros de producción propios del usuario logueado filtrando por estado, solo_ingresos_parciales, fecha y búsqueda. Con incluir_detalle=true carga sus movimientos de ingreso a almacén vinculados.',
        acceptedFilters: ['estado', 'solo_ingresos_parciales', 'search', 'fecha', 'sort_order'],
        supportsDetail: true,
        returns: 'total_coincidencias, por_estado y registros propios con cantidad_verificada, cantidad_ingresada, pendiente_por_ingresar y movimientos_ingreso si incluir_detalle=true'
      }
    ]
  },
  {
    id: 'Reglas',
    title: 'Reglas',
    section: 'DAMABRAVA',
    route: '/damabrava/reglas',
    description: 'Configuración y consulta de reglas y tarifas de producción (cernido, sellado, envasado, etiquetado) de Damabrava.',
    filters: [
      { id: 'search', title: 'Buscar por nombre de producto o palabra clave', type: 'text' }
    ],
    methods: [
      {
        id: 'reglasProduccionDamabrava.getAll',
        name: 'Consultar reglas de producción Damabrava',
        description: 'Obtiene las reglas y tarifas por proceso de Damabrava (generales, por producto o por gramaje).',
        acceptedFilters: ['search'],
        supportsDetail: false,
        returns: 'general, contiene, producto, desde_gramaje, hasta_gramaje, cernido, sellado, envasado, etiquetado'
      }
    ]
  },
  {
    id: 'Pagos',
    title: 'Pagos (Damabrava)',
    section: 'DAMABRAVA',
    route: '/damabrava/pagos',
    description: 'Cálculo, control y registro de pagos por producción en Damabrava.',
    filters: [
      { id: 'estado', title: 'Estado del pago', type: 'select', options: ['pendiente', 'pagado'] },
      { id: 'search', title: 'Buscar por responsable o beneficiario', type: 'text' }
    ],
    methods: [
      {
        id: 'pagosDamabrava.getAll',
        name: 'Consultar pagos de producción Damabrava',
        description: 'Consulta pagos por producción de Damabrava filtrando por estado y beneficiario. Usar incluir_detalle=true si el usuario pregunta qué registros de producción se incluyeron en el pago.',
        acceptedFilters: ['estado', 'search'],
        supportsDetail: true,
        detailMethod: 'pagosDamabrava.getRegistros (obtiene los registros de producción asociados al pago)',
        returns: 'fecha, fecha_inicio, fecha_fin, estado, responsable, cernido, sellado, envasado, etiquetado, extras, descuento, aumento, total_produccion, total_con_ajustes y registros si incluir_detalle=true'
      }
    ]
  }
];

module.exports = MODULES_CONTEXT;
