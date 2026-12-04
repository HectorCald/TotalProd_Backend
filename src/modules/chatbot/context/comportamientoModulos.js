/**
 * Base de conocimiento de comportamiento funcional de los módulos de TotalProd.
 * IMPORTANTE: Todo el contenido está redactado en lenguaje de negocio,
 * sin nombres de tablas, columnas, rutas API ni métodos internos.
 *
 * Los módulos aún no incluidos aquí quedan clasificados/no disponibles
 * para que Carlos indique que por el momento no cuenta con esa información.
 */

const COMPORTAMIENTO_MODULOS = {
  'Pedidos de Almacén': {
    modulo: 'Pedidos de Almacén',
    descripcion_general:
      'Permite a una sucursal solicitar productos terminados a otra sucursal (propia o de empresa asociada) y controlar todo el ciclo desde la solicitud hasta la entrega y el ingreso al inventario.',
    participantes: {
      sucursal_solicitante: 'La sucursal que crea el pedido y espera recibir los productos.',
      sucursal_destino: 'La sucursal a la que se le solicita la mercadería y que se encarga de entregarla.'
    },
    ciclo_estados: ['Pendiente', 'Entregado', 'Completado'],
    reglas_generales: [
      'No se puede crear un pedido dirigido a la misma sucursal desde la que se solicita.',
      'No se pueden mezclar productos de diferentes empresas dentro de un mismo pedido.',
      'Las acciones disponibles cambian según si quien consulta el pedido es la sucursal solicitante o la sucursal destino, y según el estado actual del pedido.'
    ],
    acciones: {
      realizar_o_crear_pedido: {
        disponible_para: 'Sucursal solicitante',
        donde: 'Almacén en modo Nuevo Pedido o botón Nuevo Pedido en Pedidos de Almacén.',
        que_hace:
          'Permite armar una canasta eligiendo productos, cantidades, tipo de precio, modalidad (por unidad o por grupo), fecha, sucursal destino y observaciones opcionales.',
        estado_resultante: 'Pendiente (genera un número correlativo de pedido para la sucursal y un código único).',
        efecto_inventario: 'No suma ni descuenta stock en ninguna sucursal.',
        efecto_finanzas: 'No crea movimientos ni genera deudas ni pagos.'
      },
      editar_pedido: {
        disponible_para: 'Solo sucursal solicitante, únicamente en estado Pendiente.',
        que_hace:
          'Carga los productos del pedido en el modo de edición para cambiar cantidades, productos, modalidad (unidades o grupos), tipo de precio, sucursal destino, fecha u observaciones, reemplazando el detalle anterior.',
        efecto_inventario: 'Ninguno.',
        efecto_finanzas: 'Ninguno.'
      },
      eliminar_pedido: {
        disponible_para: 'Solo sucursal solicitante, únicamente en estado Pendiente.',
        que_hace:
          'Elimina permanentemente el pedido y su lista de productos, y resta 1 al contador de pedidos de la sucursal solicitante.',
        efecto_inventario: 'Ninguno, porque aún no fue entregado ni ingresado.',
        efecto_finanzas: 'Ninguno.',
        nota: 'Si el pedido ya está Entregado o Completado no se puede eliminar directo; primero deben anularse el ingreso y/o la entrega (o desvincular la salida).'
      },
      entregar_pedido: {
        disponible_para: 'Solo sucursal destino (encargada de entregar), únicamente en estado Pendiente.',
        que_hace:
          'Abre la pantalla de Entrega de Pedido precargando productos, modalidad y tipo de precio, limitando cada cantidad al stock disponible real de la sucursal destino. Al confirmar se elige cliente, método de pago (incluyendo crédito con posible adelanto), descuento o aumento, ubicación y fecha.',
        estado_resultante: 'Entregado (vincula la salida generada al pedido e incrementa el contador de entregas de la sucursal solicitante).',
        efecto_inventario:
          'Descuenta el stock de los productos en la sucursal destino que entrega, creando un movimiento de salida. Todavía NO suma stock en la sucursal solicitante.',
        efecto_finanzas:
          'Registra la salida/venta. Si el pago es a crédito con cliente, genera la deuda pendiente correspondiente (descontando adelanto si hubo); si se seleccionó cliente, suma 1 a su total de órdenes.'
      },
      vincular_salida: {
        disponible_para: 'Solo sucursal destino, únicamente en estado Pendiente.',
        que_hace:
          'Permite asociar un movimiento de salida ya registrado anteriormente ingresando su código de movimiento.',
        validaciones:
          'El código debe corresponder a un movimiento de tipo salida existente, no anulado, perteneciente a la misma sucursal destino y que no esté vinculado a otro pedido.',
        estado_resultante: 'Entregado.',
        efecto_inventario: 'No vuelve a descontar stock ni crea un movimiento nuevo, porque aprovecha la salida ya existente.',
        efecto_finanzas: 'Mantiene intactos los cobros o deudas que ya tenía esa salida.'
      },
      desvincular_salida: {
        disponible_para: 'Solo sucursal destino, únicamente en estado Entregado cuando tiene una salida vinculada.',
        que_hace:
          'Rompe la relación entre el pedido y el movimiento de salida asociado, devolviendo el pedido a estado Pendiente.',
        estado_resultante: 'Pendiente.',
        efecto_inventario:
          'Ninguno: NO devuelve stock ni anula o elimina el movimiento de salida. La salida permanece activa en Movimientos.',
        efecto_finanzas:
          'Ninguno: si la salida tenía pagos o deudas asociadas, todo se conserva sin cambios.',
        diferencia_con_anular_entrega:
          'Desvincular solo separa el pedido de la salida dejando el movimiento intacto; Anular Entrega sí revierte el stock, elimina la deuda asociada y borra el movimiento de salida.'
      },
      anular_entrega: {
        disponible_para: 'Solo sucursal destino, únicamente en estado Entregado.',
        que_hace:
          'Revierte por completo la entrega: anula el movimiento de salida, desvincula salida y deuda del pedido, elimina la deuda vinculada (con sus pagos parciales si existían), elimina definitivamente el movimiento de salida y devuelve el pedido a estado Pendiente.',
        estado_resultante: 'Pendiente.',
        efecto_inventario: 'Devuelve los productos entregados al stock de la sucursal destino.',
        efecto_finanzas: 'Elimina la deuda y abonos vinculados si la entrega había sido a crédito, y resta 1 al historial de pedidos del cliente si correspondía.'
      },
      ingresar_pedido: {
        disponible_para: 'Solo sucursal solicitante, únicamente en estado Entregado.',
        que_hace:
          'Toma automáticamente los productos y cantidades del movimiento de salida entregado y registra un movimiento de entrada en la sucursal solicitante (sin volver a consumir ingredientes de recetas).',
        estado_resultante: 'Completado.',
        efecto_inventario: 'Suma los productos ingresados al stock actual de la sucursal solicitante.',
        efecto_finanzas: 'No genera deudas ni gastos adicionales.'
      },
      anular_ingreso: {
        disponible_para: 'Solo sucursal solicitante, únicamente en estado Completado.',
        que_hace:
          'Devuelve el pedido a estado Entregado quitando el vínculo de entrada, anula el movimiento de entrada generado al ingresar y elimina definitivamente ese movimiento de entrada.',
        estado_resultante: 'Entregado.',
        efecto_inventario:
          'Descuenta del stock de la sucursal solicitante las cantidades que habían ingresado. La salida y el stock ya descontado de la sucursal destino no cambian.',
        efecto_finanzas: 'No afecta la salida ni posibles deudas de la entrega.'
      },
      otras_opciones_detalle: [
        'Ver Artículos: muestra los productos solicitados, cantidades, modalidad y precios.',
        'Ver Salida / Ver Entrada: abre el comprobante del movimiento vinculado cuando existe.',
        'Copiar código y Descargar: permite copiar el código del pedido o descargarlo como comprobante.'
      ]
    }
  },

  'Pedidos de Materia Prima': {
    modulo: 'Pedidos de Materia Prima',
    descripcion_general:
      'Permite solicitar materias primas o insumos de acopio, registrar su entrega con compra y transporte, e ingresarlas finalmente al inventario de materia prima.',
    ciclo_estados: ['Pendiente', 'Entregado', 'Completado'],
    reglas_generales: [
      'Al confirmar desde la canasta de Materia Prima se genera un pedido separado por cada materia prima solicitada.',
      'A diferencia de Pedidos de Almacén, Pedidos de Materia Prima no tiene opciones de editar pedido ni de vincular o desvincular salidas.'
    ],
    acciones: {
      realizar_o_crear_pedido: {
        donde: 'Materia Prima en modo Pedidos o botón Nuevo Pedido en Pedidos de Materia Prima.',
        que_hace:
          'Se agregan materias primas a la canasta indicando cantidad y unidad de medida (por ejemplo kilogramos) y se confirma directamente creando un registro individual por producto.',
        estado_resultante: 'Pendiente.',
        efecto_inventario: 'No suma ni descuenta stock todavía.',
        efecto_finanzas: 'No registra gastos ni pagos todavía.'
      },
      eliminar_pedido: {
        cuando: 'Únicamente cuando el pedido está en estado Pendiente (el personal empleado requiere permiso de eliminación).',
        que_hace: 'Elimina el pedido de forma permanente.',
        efecto_inventario: 'Ninguno.',
        efecto_finanzas: 'Ninguno.'
      },
      entregar_pedido: {
        cuando: 'Botón principal Entregar cuando el pedido está en estado Pendiente.',
        que_hace:
          'Solicita registrar peso entregado y su medida (Kilogramo, Litro, Unidad o Metro), cantidad de piezas y su medida (Caja, Bolsa, Saco o Pieza), proveedor obligatorio, costo de compra obligatorio, costo de transporte opcional, método de pago obligatorio, estado de llegada ("Llego" o "No llego") y observaciones opcionales.',
        estado_resultante: 'Entregado.',
        efecto_inventario:
          'Todavía NO suma la materia prima al stock. El inventario recién aumenta cuando se ejecuta la opción Ingresar.',
        efecto_finanzas:
          'Crea automáticamente un gasto/pago por el costo de compra y, si se ingresó un monto de transporte mayor a cero, un segundo gasto/pago de transporte con el proveedor y método de pago indicados.'
      },
      anular_entrega: {
        cuando: 'Botón principal Anular Entrega cuando el pedido está en estado Entregado (el personal empleado requiere permiso de anulación).',
        que_hace:
          'Limpia todos los datos de entrega (peso, piezas, fecha de entrega, estado de llegada y observaciones de entrega) y devuelve el pedido a estado Pendiente.',
        estado_resultante: 'Pendiente.',
        efecto_inventario:
          'Ninguno, porque mientras está en Entregado la mercadería aún no ingresó al stock. (Si ya estaba Completado, primero se debe anular el ingreso).',
        efecto_finanzas:
          'Elimina automáticamente los gastos/pagos vinculados a esa entrega (tanto el pago de la compra como el pago de transporte si existía).'
      },
      ingresar_pedido: {
        cuando: 'Opción Ingresar dentro del menú del pedido cuando está en estado Entregado.',
        que_hace:
          'Abre la confirmación de entrada de materia prima precargando la cantidad entregada (o la solicitada) para confirmar la cantidad real que entra al inventario y observaciones opcionales. No vuelve a pedir gasto ni consume recetas.',
        estado_resultante: 'Completado (vincula el movimiento de entrada al pedido).',
        efecto_inventario: 'Crea un movimiento de entrada y suma la cantidad al stock actual de la materia prima.',
        efecto_finanzas: 'No crea nuevos gastos ni pagos porque estos ya se registraron al entregar.'
      },
      anular_ingreso: {
        cuando: 'Botón principal Anular Ingreso cuando el pedido está en estado Completado.',
        que_hace:
          'Anula el movimiento de entrada (en Materia Prima el movimiento queda marcado como anulado en el historial, no se borra), quita la referencia al movimiento y devuelve el pedido a estado Entregado. También ocurre si ese movimiento de entrada se anula directamente desde Movimientos de Materia Prima.',
        estado_resultante: 'Entregado.',
        efecto_inventario: 'Descuenta del stock de materia prima la cantidad que había ingresado ese movimiento.',
        efecto_finanzas:
          'Mantiene intactos los gastos/pagos de compra y transporte registrados en la entrega. Si también se desean eliminar los pagos, después se debe usar Anular Entrega.'
      },
      otras_opciones_detalle: [
        'Pago Compra y Pago Transporte: permiten consultar el comprobante de los gastos generados al entregar (en estados Entregado o Completado).',
        'Ver Movimiento: abre el detalle de la entrada en Materia Prima (en estado Completado).',
        'Copiar código: copia el código identificador del pedido.'
      ]
    }
  },

  'Movimientos de Almacén': {
    modulo: 'Movimientos de Almacén (Entradas, Salidas y Ventas)',
    descripcion_general:
      'Registra y controla las entradas y salidas/ventas de productos terminados en Almacén General, afectando automáticamente el stock de la sucursal, deudas a crédito, gastos de compra y consumo de recetas.',
    estados: ['finalizado', 'anulado'],
    acciones: {
      realizar_venta_o_salida: {
        donde: 'Desde Almacén General (opción Venta / Salida) o botón Nuevo Movimiento en Movimientos de Almacén.',
        que_hace:
          'Permite armar una canasta con tipo de precio y modalidad (por unidad o por grupo), limitada al stock disponible actual de la sucursal. Al confirmar solicita fecha, método de pago, cliente (obligatorio si es a crédito; opcional en otros métodos), adelanto opcional si es a crédito (menor al total final), descuento o aumento (en Bs. o porcentaje), concepto opcional y ubicación geográfica obligatoria (toma la del cliente o la del dispositivo/mapa).',
        regla_ubicacion_cliente:
          'Si se selecciona un cliente que aún no tenía ubicación guardada, el sistema guarda automáticamente esa ubicación en la ficha del cliente.',
        estado_resultante: 'Finalizado (genera código de comprobante único).',
        efecto_inventario: 'Descuenta inmediatamente las cantidades vendidas del stock de la sucursal actual.',
        efecto_finanzas:
          'Si el método de pago es Crédito con cliente, crea automáticamente una deuda por el total final (con vencimiento a un mes) y, si hubo adelanto, registra ese adelanto como primer pago parcial. Además suma 1 al contador de órdenes del cliente.'
      },
      realizar_entrada_o_nuevo_ingreso: {
        donde: 'Desde Almacén General (opción Nuevo Ingreso / Entrada).',
        que_hace:
          'Permite agregar productos a la canasta indicando tipo de precio, modalidad (unidad o grupo), fecha y concepto opcional. Incluye dos opciones opcionales: "Registrar pago" (costo obligatorio, proveedor opcional y método de pago obligatorio) y "Consumir receta" (solo visible si algún producto tiene receta).',
        estado_resultante: 'Finalizado.',
        efecto_inventario:
          'Suma las cantidades ingresadas al stock de la sucursal actual. Si se marcó Consumir receta, primero valida stock suficiente de cada materia prima de la receta y luego descuenta esos ingredientes del inventario de Materia Prima (si falta algún ingrediente, no registra la entrada).',
        efecto_finanzas:
          'Si se activó Registrar pago con costo mayor a cero, crea automáticamente un gasto/pago vinculado a esta entrada.'
      },
      editar_movimiento: {
        cuando: 'En Movimientos de Almacén, únicamente mientras el movimiento esté Finalizado (no anulado).',
        que_hace:
          'Permite modificar únicamente el método de pago, el cliente asignado, el concepto y la ubicación (si se asigna un cliente sin ubicación previa, hereda la del movimiento).',
        efecto_inventario: 'Ninguno: no permite cambiar productos ni cantidades, por lo que el stock no se altera.',
        efecto_finanzas: 'Actualiza los datos informativos del comprobante.'
      },
      copiar_salida: {
        cuando: 'Disponible en salidas o ventas (no en entradas).',
        que_hace:
          'Abre la pantalla de Venta precargando los mismos productos (ajustados al stock disponible actual), modalidad, tipo de precio, cliente, descuentos/aumentos, método de pago y concepto para registrar un nuevo movimiento sin modificar el original.'
      },
      anular_movimiento: {
        cuando: 'Únicamente cuando el movimiento está Finalizado (requiere permiso de anulación si es empleado).',
        que_hace:
          'Cambia el estado del movimiento a Anulado (permanece visible en el historial), revierte el stock y limpia relaciones financieras.',
        efecto_inventario:
          'Si era una Salida/Venta, devuelve los productos al stock de la sucursal. Si era una Entrada, descuenta del stock lo ingresado; y si esa entrada había consumido receta, devuelve los ingredientes consumidos a Materia Prima.',
        efecto_finanzas_y_relaciones:
          'Elimina automáticamente las deudas asociadas (y sus pagos parciales) y los gastos/pagos vinculados; además resta 1 al contador de órdenes del cliente si existía.',
        restricciones_con_pedidos_y_produccion:
          'Si está ligado a un pedido de almacén ya Completado, no permite anular; si el pedido estaba Entregado, lo devuelve a Pendiente. Si la entrada provenía de producción Damabrava, descuenta la cantidad ingresada del registro de producción (pudiendo devolverlo de Ingresado a Verificado).'
      },
      eliminar_movimiento: {
        cuando: 'Únicamente cuando el movimiento ya fue Anulado previamente (requiere permiso de eliminación).',
        que_hace:
          'Elimina definitivamente el movimiento, su detalle de productos y cualquier deuda residual vinculada.',
        restricciones:
          'No permite eliminar movimientos activos (sin anular) ni movimientos asociados a un pedido de almacén vigente.',
        efecto_inventario: 'Ninguno adicional al eliminar, ya que el stock se revirtió al anular previamente.'
      },
      otras_opciones_detalle: [
        'Ver Artículos: muestra el listado de productos, cantidades, precios y subtotales.',
        'Ver Pago / Ver Deuda / Ver Pedido: abre el gasto, la deuda o el pedido vinculado cuando existen.',
        'Ver Ubicación: muestra en el mapa la ubicación registrada en la salida.',
        'Descargar y Copiar: genera nota de entrega descargable o copia el identificador del comprobante.'
      ]
    }
  },

  'Movimientos de Materia Prima': {
    modulo: 'Movimientos de Materia Prima (Acopio)',
    descripcion_general:
      'Controla las entradas, salidas y consumos por receta de materias primas e insumos, actualizando directamente el stock de Materia Prima y los gastos asociados.',
    estados: ['finalizado', 'anulado'],
    reglas_generales: [
      'Los movimientos automáticos de consumo de receta ligados a una entrada no se editan, anulan ni eliminan por separado; se gestionan anulando la entrada principal que los originó.'
    ],
    acciones: {
      realizar_entrada: {
        donde: 'Desde Materia Prima (opción Nuevo Ingreso / Entrada).',
        que_hace:
          'Registra el ingreso de una cantidad específica de materia prima con observaciones opcionales. Cuando no proviene de un pedido, ofrece las opciones "Registrar pago" (costo, proveedor opcional y método de pago) y "Consumir receta" (permite revisar o ajustar las cantidades de ingredientes a descontar).',
        estado_resultante: 'Finalizado.',
        efecto_inventario:
          'Suma la cantidad ingresada al stock actual de la materia prima. Si se marcó Consumir receta, primero valida stock suficiente de los ingredientes y luego los descuenta generando consumos de receta vinculados a la entrada.',
        efecto_finanzas:
          'Si se activó Registrar pago, crea automáticamente un gasto/pago vinculado a la entrada.'
      },
      realizar_salida: {
        donde: 'Desde Materia Prima (opción Nueva Salida) o botón Nuevo Movimiento en Movimientos Materia Prima.',
        que_hace:
          'Registra la salida de una cantidad de materia prima con observaciones opcionales y cliente opcional.',
        validacion: 'No permite registrar la salida si no hay stock suficiente en inventario.',
        estado_resultante: 'Finalizado.',
        efecto_inventario: 'Descuenta la cantidad del stock actual de la materia prima.'
      },
      editar_movimiento: {
        cuando: 'Disponible cuando el movimiento está activo y no es un consumo automático de receta.',
        efecto_inventario: 'No cambia cantidades ni altera el stock.'
      },
      anular_movimiento: {
        cuando: 'Disponible cuando está activo y no es un consumo de receta (requiere permiso de anulación si es empleado).',
        que_hace: 'Marca el movimiento como Anulado en el historial (no lo borra) y revierte sus efectos.',
        efecto_inventario:
          'Si era Salida, devuelve la cantidad al stock de materia prima. Si era Entrada, descuenta del stock la cantidad ingresada y, si había consumido receta, devuelve los ingredientes al inventario y elimina los consumos internos asociados.',
        efecto_finanzas_y_pedidos:
          'Elimina automáticamente el gasto/pago vinculado a la entrada. Si la entrada estaba vinculada a un pedido de Materia Prima, devuelve el pedido de Completado a Entregado (manteniendo los gastos de entrega del pedido). Si estuviera vinculada a un pedido de almacén, bloquea la anulación.'
      },
      eliminar_movimiento: {
        cuando: 'Únicamente cuando el movimiento ya está Anulado y no es un consumo de receta (requiere permiso de eliminación).',
        que_hace: 'Elimina definitivamente el registro del movimiento.',
        efecto_inventario: 'Ninguno adicional, ya que el stock se revirtió al anular.'
      },
      otras_opciones_detalle: [
        'Ver Pago: abre el gasto vinculado cuando la entrada registró pago.',
        'Ver Pedido: abre el pedido de materia prima asociado cuando aplica.',
        'Copiar: copia el código de comprobante.'
      ]
    }
  },

  'Producción Damabrava': {
    modulo: 'Damabrava (Mi Producción, Verificación, Reglas y Pagos)',
    descripcion_general:
      'Gestiona el flujo completo de producción: registro del operario (Mi Producción), verificación de cantidades reales e ingreso parcial o total al inventario de Almacén (Verificación), tarifas por proceso (Reglas) y liquidación de pagos al personal (Pagos).',
    ciclo_estados_produccion: ['pendiente', 'verificado', 'Ingresado'],
    reglas_generales: [
      'Para registrar cualquier producción en Damabrava es obligatorio que el producto seleccionado tenga una receta configurada.',
      'La materia prima de la receta se descuenta al crear el registro de producción (no al ingresarlo a Almacén); al verificar se ajustan solo las diferencias.',
      'El producto terminado recién suma stock en Almacén cuando se ejecuta Ingresar Producción desde Verificación.'
    ],
    acciones: {
      registrar_produccion_mi_produccion: {
        donde: 'Damabrava → Mi Producción (botón para nuevo registro / Formulario).',
        que_hace:
          'Permite seleccionar un producto terminado con receta, número de lote, proceso (Cernido, Seleccionado o Ninguno), tiempo de microondas en segundos, cantidad de terminados y fecha de vencimiento.',
        estado_resultante: 'Pendiente.',
        efecto_inventario:
          'Valida stock suficiente y descuenta automáticamente de Materia Prima todos los ingredientes de la receta según la cantidad de terminados registrada. Si falta algún ingrediente, impide crear el registro. Todavía NO suma productos terminados al stock de Almacén.'
      },
      eliminar_registro: {
        donde: 'Damabrava → Verificación (en el menú del detalle, únicamente en estado Pendiente).',
        que_hace: 'Elimina definitivamente el registro de producción.',
        efecto_inventario:
          'Devuelve automáticamente a Materia Prima los ingredientes de la receta correspondientes a los terminados registrados inicialmente.'
      },
      verificar_registro: {
        donde: 'Damabrava → Verificación (botón principal Verificar cuando está en estado Pendiente).',
        que_hace:
          'Permite ingresar la cantidad real verificada y observaciones opcionales.',
        estado_resultante: 'Verificado.',
        efecto_inventario:
          'Compara la cantidad verificada contra los terminados registrados inicialmente: si es igual no ajusta materia prima; si es mayor valida stock y descuenta de Materia Prima los ingredientes de la diferencia; si es menor devuelve a Materia Prima los ingredientes de la diferencia no producida. Aún NO suma stock terminado a Almacén.'
      },
      anular_verificacion: {
        donde: 'Damabrava → Verificación (opción Anular en estado Verificado, únicamente cuando la cantidad ingresada a Almacén es 0).',
        que_hace:
          'Quita los datos de verificación y devuelve el registro a estado Pendiente.',
        restriccion:
          'No permite anular la verificación si ya existe alguna cantidad ingresada a Almacén; en ese caso primero deben anularse los movimientos de ingreso.',
        efecto_inventario:
          'Revierte el ajuste de ingredientes realizado en la verificación (devuelve los ingredientes restados de más o vuelve a descontar los que se habían devuelto si hay stock disponible).'
      },
      ingresar_produccion_a_almacen: {
        donde: 'Damabrava → Verificación (botón principal Ingresar Producción cuando está Verificado y queda saldo disponible por ingresar).',
        que_hace:
          'Permite ingresar todo o una parte de la cantidad verificada disponible al inventario de Almacén (soporta ingresos parciales y muestra equivalencia en grupos/unidades).',
        estado_resultante:
          'Si la suma ingresada alcanza el total verificado, cambia a estado Ingresado; si es un ingreso parcial menor al total verificado, permanece en Verificado.',
        efecto_inventario:
          'Crea un movimiento de entrada en Almacén ligado a este registro y suma las unidades ingresadas al stock de Almacén. No vuelve a descontar ingredientes de materia prima porque ya se descontaron al registrar y verificar.'
      },
      anular_ingreso_de_produccion: {
        como_ocurre: 'Abriendo un movimiento del Historial de Ingresos en el detalle de Verificación (o desde Movimientos de Almacén) y anulando esa entrada.',
        efecto_inventario:
          'Descuenta del stock de Almacén la cantidad que había ingresado ese movimiento y la resta de la cantidad ingresada del registro de producción.',
        efecto_estado:
          'Si el registro estaba en estado Ingresado y tras restar queda por debajo de la cantidad verificada, vuelve automáticamente a estado Verificado.'
      },
      exportar_verificacion: {
        donde: 'Damabrava → Verificación.',
        que_hace: 'Exporta a un archivo Excel todos los registros según la búsqueda y filtros aplicados actualmente (estado, responsable, fechas).'
      },
      reglas_de_produccion: {
        donde: 'Damabrava → Reglas.',
        que_hace:
          'Permite definir las tarifas pagadas por los procesos Cernido, Sellado, Envasado y Etiquetado. Existen tres tipos: Regla General (aplica por defecto), Regla Especial (para un producto concreto o productos cuyo nombre contenga una palabra clave) y Regla por Gramaje (aplica según rango de gramaje del producto).'
      },
      calcular_pago_rapido: {
        donde: 'Damabrava → Verificación (opción Calcular pago en el detalle del registro).',
        que_hace:
          'Calcula y muestra en pantalla el monto correspondiente por proceso usando la regla aplicable (toma la cantidad verificada si está Verificado o Ingresado, o terminados si está Pendiente) sin guardar ni generar ningún pago en reportes. Requiere permiso de información financiera si es empleado.'
      },
      pagos_de_produccion: {
        donde: 'Damabrava → Pagos.',
        acciones_pago: {
          registrar_pago:
            'Busca los registros de producción de un responsable en un rango de fechas, calcula el pago por proceso según las reglas (usando cantidad verificada cuando existe o terminados si está pendiente), permite agregar extras, aumentos o descuentos, y guarda el pago en estado Pendiente vinculado a esos registros. No afecta inventario.',
          marcar_pagado: 'Cambia el estado del pago de Pendiente a Pagado.',
          anular_pago: 'Devuelve un pago de estado Pagado a Pendiente en los reportes (no altera registros de producción ni inventario).',
          eliminar_pago: 'Elimina definitivamente el registro de pago y su vínculo con los registros de producción (sin eliminar los registros de producción ni alterar el inventario).'
        }
      }
    }
  }
};

const TEMAS_COMPORTAMIENTO_DISPONIBLES = [
  {
    clave: 'pedidos_almacen',
    descripcion: 'Comportamiento completo de Pedidos de Almacén (crear, editar, eliminar, entregar, vincular salida, desvincular salida, anular entrega, ingresar, anular ingreso).'
  },
  {
    clave: 'pedidos_materia_prima',
    descripcion: 'Comportamiento completo de Pedidos de Materia Prima / Acopio (crear, eliminar, entregar con peso/piezas/gastos, anular entrega, ingresar, anular ingreso).'
  },
  {
    clave: 'pedidos',
    descripcion: 'Comportamiento general de Pedidos cuando el usuario no especifica si es Almacén o Materia Prima (incluye ambos casos y sus diferencias).'
  },
  {
    clave: 'movimientos_almacen',
    descripcion: 'Comportamiento de Movimientos de Almacén: ventas/salidas, nuevos ingresos/entradas (pago y consumir receta), editar, copiar salida, anular y eliminar movimientos.'
  },
  {
    clave: 'movimientos_materia_prima',
    descripcion: 'Comportamiento de Movimientos de Materia Prima: entradas (pago y consumir receta), salidas, editar, anular y eliminar movimientos.'
  },
  {
    clave: 'movimientos',
    descripcion: 'Comportamiento general de Movimientos (entradas, salidas/ventas, editar, copiar, anular, eliminar) cuando no especifica si es Almacén o Materia Prima.'
  },
  {
    clave: 'damabrava',
    descripcion: 'Comportamiento completo de Damabrava: Mi Producción, Verificación (ajustes de receta, anular verificación, eliminar, ingresar a almacén parcial/total, exportar), Reglas y Pagos de producción.'
  }
];

const obtenerComportamientoPorClave = (clave) => {
  if (!clave || typeof clave !== 'string') return null;
  const normalizada = clave.trim().toLowerCase();

  if (normalizada === 'pedidos_almacen') {
    return {
      disponible: true,
      tema: 'Pedidos de Almacén',
      comportamiento: { 'Pedidos de Almacén': COMPORTAMIENTO_MODULOS['Pedidos de Almacén'] }
    };
  }

  if (normalizada === 'pedidos_materia_prima' || normalizada === 'pedidos_acopio') {
    return {
      disponible: true,
      tema: 'Pedidos de Materia Prima',
      comportamiento: { 'Pedidos de Materia Prima': COMPORTAMIENTO_MODULOS['Pedidos de Materia Prima'] }
    };
  }

  if (normalizada === 'pedidos') {
    return {
      disponible: true,
      tema: 'Pedidos (Almacén y Materia Prima)',
      comportamiento: {
        'Pedidos de Almacén': COMPORTAMIENTO_MODULOS['Pedidos de Almacén'],
        'Pedidos de Materia Prima': COMPORTAMIENTO_MODULOS['Pedidos de Materia Prima']
      }
    };
  }

  if (normalizada === 'movimientos_almacen') {
    return {
      disponible: true,
      tema: 'Movimientos de Almacén',
      comportamiento: { 'Movimientos de Almacén': COMPORTAMIENTO_MODULOS['Movimientos de Almacén'] }
    };
  }

  if (normalizada === 'movimientos_materia_prima' || normalizada === 'movimientos_acopio') {
    return {
      disponible: true,
      tema: 'Movimientos de Materia Prima',
      comportamiento: { 'Movimientos de Materia Prima': COMPORTAMIENTO_MODULOS['Movimientos de Materia Prima'] }
    };
  }

  if (normalizada === 'movimientos') {
    return {
      disponible: true,
      tema: 'Movimientos (Almacén y Materia Prima)',
      comportamiento: {
        'Movimientos de Almacén': COMPORTAMIENTO_MODULOS['Movimientos de Almacén'],
        'Movimientos de Materia Prima': COMPORTAMIENTO_MODULOS['Movimientos de Materia Prima']
      }
    };
  }

  if (normalizada === 'damabrava') {
    return {
      disponible: true,
      tema: 'Producción Damabrava',
      comportamiento: { 'Producción Damabrava': COMPORTAMIENTO_MODULOS['Producción Damabrava'] }
    };
  }

  return null;
};

module.exports = {
  COMPORTAMIENTO_MODULOS,
  TEMAS_COMPORTAMIENTO_DISPONIBLES,
  obtenerComportamientoPorClave
};