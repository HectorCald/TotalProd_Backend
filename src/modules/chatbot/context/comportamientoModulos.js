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
  },

  Cotizaciones: {
    modulo: 'Cotizaciones',
    descripcion_general:
      'Permite armar proformas o presupuestos de productos terminados de Almacén para clientes, controlar su aprobación y convertirlas posteriormente en una venta o marcarlas como completadas sin afectar el stock ni las finanzas hasta concretar la venta.',
    ciclo_estados: ['Pendiente', 'Aprobada', 'Completado'],
    reglas_generales: [
      'A diferencia de una venta directa, al armar la canasta de cotización NO existe límite por stock disponible: se pueden cotizar cantidades mayores al stock actual o productos sin stock.',
      'Mientras se arma una nueva cotización, la canasta conserva su borrador automáticamente con productos, cantidades y precios personalizados hasta confirmarla o vaciarla.',
      'Crear, aprobar, anular aprobación, completar o anular completado una cotización NO descuenta ni reserva stock en Almacén y NO registra ventas, deudas ni pagos.',
      'No existe una opción de edición directa sobre una cotización ya emitida; para modificarla se debe usar Copiar (y si la anterior sigue Pendiente, puede eliminarse).'
    ],
    acciones: {
      crear_o_emitir_cotizacion: {
        donde: 'Almacén en modo Cotizar o botón Nueva Cotización en el módulo Cotizaciones.',
        que_hace:
          'Permite armar una canasta eligiendo productos, cantidades (sin tope de stock), tipo de precio, modalidad (Por Unidad o Por Grupo) y permitiendo editar manualmente el precio unitario o de grupo de cada producto. Al confirmar solicita obligatoriamente fecha de registro, cliente, método de pago y fecha de vencimiento (por defecto un mes después), además de descuento o aumento opcional en monto fijo (Bs.) o porcentaje (%).',
        regla_descuento_cliente:
          'Si el cliente seleccionado tiene un porcentaje de descuento o comisión configurado en su ficha, al elegirlo se autocompleta automáticamente ese porcentaje en el campo Descuento.',
        estado_resultante: 'Pendiente (asigna un número correlativo de cotización para la sucursal y un código único).',
        efecto_inventario: 'Ninguno: no reserva ni descuenta stock.',
        efecto_finanzas: 'Ninguno: no crea movimientos, cobros, deudas ni suma órdenes al cliente.'
      },
      aprobar_cotizacion: {
        cuando: 'Disponible únicamente cuando la cotización está en estado Pendiente.',
        que_hace: 'Cambia la cotización a estado Aprobada para habilitar su conversión a venta o cierre.',
        estado_resultante: 'Aprobada.',
        efecto_inventario: 'Ninguno.',
        efecto_finanzas: 'Ninguno.'
      },
      anular_aprobacion: {
        cuando: 'Disponible únicamente cuando la cotización está en estado Aprobada.',
        que_hace: 'Revierte la aprobación y devuelve la cotización a estado Pendiente.',
        estado_resultante: 'Pendiente.',
        efecto_inventario: 'Ninguno.',
        efecto_finanzas: 'Ninguno.'
      },
      realizar_venta_desde_cotizacion: {
        cuando: 'Disponible únicamente cuando la cotización está en estado Aprobada.',
        que_hace:
          'Abre Almacén en modo Venta desde Cotización precargando productos, cantidades, modalidad (grupos o unidades), tipo de precio, cliente, método de pago y descuentos o aumentos de la cotización. Al precargar y confirmar, las cantidades se ajustan y limitan automáticamente al stock disponible real actual de la sucursal.',
        estado_cotizacion:
          'Realizar la venta crea el movimiento de salida normal, pero NO cambia automáticamente el estado de la cotización (sigue Aprobada hasta que el usuario decida marcarla manualmente como Completado).',
        efecto_inventario: 'Descuenta del stock de la sucursal las cantidades finalmente confirmadas en la venta.',
        efecto_finanzas:
          'Registra la venta/salida con su método de pago (generando deuda si es a crédito con cliente y sumando 1 al total de órdenes del cliente).'
      },
      completar_cotizacion: {
        cuando: 'Disponible únicamente cuando la cotización está en estado Aprobada.',
        que_hace: 'Marca manualmente la cotización como finalizada.',
        estado_resultante: 'Completado.',
        efecto_inventario: 'Ninguno: por sí sola no crea una salida ni descuenta productos (si hubo venta previa, el stock ya se descontó allí).',
        efecto_finanzas: 'Ninguno adicional.'
      },
      anular_completado: {
        cuando: 'Disponible únicamente cuando la cotización está en estado Completado.',
        que_hace: 'Devuelve la cotización de estado Completado a estado Aprobada.',
        estado_resultante: 'Aprobada.',
        efecto_inventario: 'Ninguno: no revierte ni elimina ninguna venta que se haya realizado por separado.',
        efecto_finanzas: 'Ninguno.'
      },
      copiar_cotizacion: {
        cuando: 'Disponible en cualquier estado de la cotización.',
        que_hace:
          'Abre Almacén en modo Cotizar precargando los productos, cantidades (sin límite de stock), modalidad, tipo de precio, cliente, descuentos o aumentos, método de pago y fecha para emitir una nueva cotización sin alterar la original.'
      },
      eliminar_cotizacion: {
        cuando: 'Disponible únicamente cuando la cotización está en estado Pendiente.',
        que_hace: 'Elimina definitivamente la cotización y su detalle de productos cotizados.',
        efecto_inventario: 'Ninguno.',
        efecto_finanzas: 'Ninguno.'
      },
      otras_opciones_detalle: [
        'Ver Artículos: muestra los productos cotizados, cantidades, modalidad y precios.',
        'Descargar: genera el comprobante de la cotización con detalle de productos, fechas, cliente y cálculos financieros.',
        'Copiar código: copia el código único de la cotización.'
      ]
    }
  },

  Conteos: {
    modulo: 'Conteos (Arqueos de Inventario)',
    descripcion_general:
      'Permite realizar conteos físicos o arqueos periódicos de inventario en Almacén General o Materia Prima para comparar el stock del sistema contra el físico real y, opcionalmente, reemplazar las existencias del sistema con lo contado.',
    tipos_conteo: ['Almacén General', 'Materia Prima'],
    reglas_generales: [
      'Al abrir Nuevo Conteo, si la empresa es únicamente de ventas pasa directo a Almacén General; de lo contrario permite elegir entre Almacén General y Materia Prima.',
      'Solo se guardan en el detalle del conteo los productos cuyo stock en sistema o físico contado sea mayor a 0.',
      'Si un producto queda con el campo físico vacío al guardar, el sistema asume que su físico equivale al stock actual del sistema (sin diferencia).',
      'Guardar un conteo NO modifica el stock real por sí solo ni crea movimientos ni registros financieros; solo guarda la fotografía comparativa (sistema vs físico).',
      'No existe una opción de editar un conteo después de guardarlo; para volver a auditar se crea un nuevo conteo.'
    ],
    acciones: {
      crear_o_registrar_conteo: {
        donde: 'Módulo Conteos → botón Nuevo Conteo (eligiendo Almacén General o Materia Prima).',
        que_hace:
          'Lista todos los productos del inventario seleccionado con su stock actual, permite filtrar por categoría y guarda un borrador automático mientras se cargan cantidades. En Almacén General permite contar Por Unidades (enteros) o Por Grupos (entero = grupos y decimal = unidades sueltas adicionales). En Materia Prima admite decimales y un campo de observaciones/justificación por insumo. Al digitar muestra si cuadra, sobra o falta.',
        efecto_inventario: 'Ninguno al guardar: el stock del inventario no cambia hasta que se ejecute explícitamente Reemplazar Stock.',
        efecto_finanzas: 'Ninguno.'
      },
      ver_articulos_y_diferencias: {
        donde: 'Detalle del conteo → botón Ver Artículos.',
        que_hace:
          'Muestra producto, stock del Sistema, stock Físico y Diferencia (además de Observaciones en Materia Prima), con búsqueda, orden alfabético y filtro visual por diferencia: Gris (0), Verde (sobrante), Naranja (faltante menor o igual a 1, solo en Materia Prima) y Rojo (faltante).'
      },
      reemplazar_stock: {
        donde: 'Detalle del conteo → menú de opciones → Reemplazar Stock (el personal empleado requiere permiso de reemplazo).',
        que_hace:
          'Toma las cantidades físicas registradas en ese conteo y sobreescribe con ellas el stock actual de esos productos en la sucursal (para Almacén) o el stock actual de insumos (para Materia Prima con precisión de dos decimales).',
        efecto_inventario:
          'Actualiza directamente las existencias actuales al valor físico contado. No crea movimientos de entrada o salida en Movimientos ni modifica el historial de pedidos/ventas.',
        efecto_finanzas: 'Ninguno.'
      },
      eliminar_conteo: {
        donde: 'Detalle del conteo → menú de opciones → Eliminar (el personal empleado requiere permiso de eliminación).',
        que_hace: 'Elimina definitivamente el registro histórico del conteo y su detalle de productos.',
        efecto_inventario:
          'Ninguno: NO revierte el inventario. Si previamente se había ejecutado Reemplazar Stock con ese conteo, los stocks actuales en inventario permanecen sin cambios.',
        efecto_finanzas: 'Ninguno.'
      }
    }
  },

  'Almacén General': {
    modulo: 'Almacén General (Catálogo, Inventario y Recetas de Productos Terminados)',
    descripcion_general:
      'Gestiona el catálogo de productos terminados, sus precios, agrupación por cajas/lotes, stock independiente por sucursal, stock mínimo y recetas de producción, además de servir como punto de inicio para Venta, Nuevo Ingreso, Nuevo Pedido y Nueva Cotización.',
    reglas_generales: [
      'No se pueden crear dos productos con el mismo nombre dentro de la misma empresa (sin distinguir mayúsculas o minúsculas).',
      'El stock se administra de forma independiente por sucursal, aunque el producto pertenezca al catálogo de la empresa.',
      'Si existen empresas asociadas, sus productos pueden verse en Almacén General en modo solo lectura (sin opción de editarlos ni eliminarlos).',
      'Si la empresa es de tipo solo ventas, la sección y funcionalidad de recetas no se muestra ni aplica.',
      'Indicador visual de stock: rojo (Sin stock) cuando es 0 o menor; alerta/bajo cuando es menor o igual al stock mínimo configurado (y advertencia hasta 1.5 veces el mínimo); sin mínimo configurado advierte con 5 o menos unidades.'
    ],
    acciones: {
      crear_o_editar_producto: {
        donde: 'Almacén General → Inventario (botón Nuevo Producto o Editar dentro del detalle del producto; el personal empleado requiere permiso de creación o edición).',
        que_hace:
          'Permite definir nombre (obligatorio), stock actual entero en la sucursal, precios para cada tipo de precio configurado y campos opcionales como descripción, stock mínimo, código de barras, cantidad por grupo (para ventas/pedidos/conteos por grupo), múltiples categorías, costo de compra y receta de ingredientes de Materia Prima.',
        regla_edicion_stock_directo:
          'Modificar el stock directamente al editar un producto actualiza el stock de la sucursal de forma inmediata, pero NO crea un movimiento en Movimientos de Almacén ni genera pagos ni consume recetas.',
        efecto_finanzas: 'Ninguno al crear o editar la ficha del producto.'
      },
      ver_detalle_producto: {
        que_hace:
          'Muestra estado de stock, cantidad en unidades y su equivalencia en grupos completos más unidades sueltas (si tiene grupo configurado), código de barras copiable, categorías, costo de compra y desplegables para consultar todos sus precios y los ingredientes de su receta.'
      },
      eliminar_producto: {
        donde: 'Detalle del producto → menú → Eliminar (requiere permiso de eliminación en empleados; bloqueado para productos solo lectura de empresas asociadas).',
        restricciones:
          'No permite eliminar el producto si ya está incluido en pedidos de almacén existentes (primero deben eliminarse o modificarse esos pedidos).',
        efecto_inventario_y_datos:
          'Elimina definitivamente el producto junto con sus precios, su relación de stock en sucursales y su receta asociada.'
      },
      operaciones_desde_almacen: {
        que_hace:
          'Según los permisos asignados al usuario, permite pasar a los modos de Venta (limita cantidades al stock real disponible), Nuevo Ingreso, Nuevo Pedido o Nueva Cotización.'
      }
    }
  },

  'Materia Prima': {
    modulo: 'Materia Prima (Insumos, Unidades de Medida y Recetas de Acopio)',
    descripcion_general:
      'Administra el inventario de materias primas e insumos de producción, admitiendo cantidades decimales según unidad de medida, control de stock mínimo, recetas entre insumos y accesos rápidos a ingresos, salidas y pedidos de acopio.',
    reglas_generales: [
      'No se pueden crear dos materias primas con el mismo nombre dentro de la misma empresa.',
      'El stock y las cantidades admiten decimales según la unidad de medida configurada; sin embargo, si un ingrediente en una receta está medido en Unidad, la cantidad ingresada en la receta se restringe a enteros.',
      'Bloqueo de unidad de medida: una vez que la materia prima tiene movimientos de inventario registrados, ya NO permite cambiar su tipo de unidad de medida al editarla.',
      'Una materia prima puede tener receta compuesta por otras materias primas (sin repetirse ni incluirse a sí misma).'
    ],
    acciones: {
      crear_o_editar_materia_prima: {
        donde: 'Materia Prima → Inventario (botón Nuevo Producto o Editar en el detalle; requiere permiso de creación o edición en empleados).',
        que_hace:
          'Solicita nombre, stock actual y tipo de unidad de medida como obligatorios, además de descripción, stock mínimo, categoría y receta opcional de otros insumos.',
        regla_edicion_stock_directo:
          'Cambiar el stock al editar la ficha actualiza directamente la existencia actual sin generar movimientos en el historial ni registrar gastos.'
      },
      ver_detalle_materia_prima: {
        que_hace:
          'Muestra el estado (Disponible, Stock bajo o Sin stock), stock actual y stock mínimo con su unidad de medida, categoría, descripción y el listado desplegable de receta si tiene ingredientes configurados.'
      },
      eliminar_materia_prima: {
        donde: 'Detalle de la materia prima → menú → Eliminar (requiere permiso de eliminación en empleados).',
        restricciones:
          'No permite eliminar la materia prima si ya tiene movimientos registrados o si está siendo usada como ingrediente en la receta de otro producto.',
        que_hace: 'Si cumple las validaciones, elimina definitivamente el insumo y su receta propia asociada.'
      },
      operaciones_desde_materia_prima: {
        que_hace:
          'En modo Nuevo Ingreso o Nueva Salida, al tocar una materia prima abre directamente el formulario de entrada (con opción de pago y consumir receta) o salida (validando que el stock sea mayor a 0). En modo Nuevo Pedido habilita la canasta para solicitar insumos.'
      }
    }
  },

  Clientes: {
    modulo: 'Clientes',
    descripcion_general:
      'Administra el directorio de clientes de la sucursal con sus datos de contacto, porcentaje de descuento habitual, ubicación geográfica en mapa, conteo de pedidos, saldo de deuda pendiente e importación/exportación en Excel.',
    estados: ['Activo', 'Inactivo'],
    reglas_generales: [
      'Si un cliente tiene configurado un porcentaje de descuento o tarifa (0% a 100%), al seleccionarlo en una Venta o Cotización se autocompleta automáticamente ese porcentaje en el campo Descuento.',
      'Si se registra una Venta/Salida para un cliente que todavía no tiene ubicación guardada, el sistema guarda esa ubicación automáticamente en su ficha.'
    ],
    acciones: {
      crear_o_editar_cliente: {
        donde: 'Módulo Clientes (botón Nuevo Cliente o Editar en el detalle; editar requiere permiso de edición si es empleado).',
        que_hace:
          'Solicita Nombre completo (obligatorio) y opcionalmente celular (en móvil compatible permite elegir desde la agenda de contactos), descripción, total de pedidos, % de tarifa/descuento (0% a 100%), ubicación en mapa con dirección descriptiva y estado Activo/Inactivo al editar (al crear nace Activo).'
      },
      ver_detalle_cliente: {
        que_hace:
          'Muestra estado, teléfono con copia y acceso directo a WhatsApp, desglose de dirección y botón Ver en mapa, notas, cantidad de pedidos, % descuento y la deuda pendiente total calculada en tiempo real.'
      },
      exportar_e_importar_excel: {
        donde: 'Opciones del módulo Clientes → Exportar / Importar.',
        que_hace:
          'Exportar descarga un archivo Excel con la lista de clientes cargados y sus columnas exactas. Importar valida exactamente las mismas columnas de exportación y actualiza de forma masiva los datos de clientes ya existentes (identificados por su identificador y nombre; no crea registros nuevos sin identificador). Requiere permiso de edición en empleados.'
      },
      eliminar_cliente: {
        donde: 'Detalle del cliente → menú → Eliminar (requiere permiso de eliminación en empleados).',
        restricciones:
          'No permite eliminar un cliente si ya está vinculado a movimientos o deudas existentes; en ese caso debe cambiarse su estado a Inactivo.'
      }
    }
  },

  Proveedores: {
    modulo: 'Proveedores',
    descripcion_general:
      'Administra el directorio de proveedores de la sucursal, su calificación en estrellas, volumen de compras, cantidad de productos abastecidos y análisis de costo por kilogramo de las últimas compras de acopio.',
    acciones: {
      crear_o_editar_proveedor: {
        donde: 'Módulo Proveedores (botón Nuevo Proveedor o Editar en el detalle; editar requiere permiso de edición en empleados).',
        que_hace:
          'Solicita Nombre completo (obligatorio), celular (importable desde contactos en móvil compatible), descripción y calificación de 0 a 5 estrellas (por defecto 1).'
      },
      ver_detalle_y_calificacion_rapida: {
        que_hace:
          'Muestra teléfono con copia y WhatsApp, descripción, cantidad total de compras registradas, cantidad de productos abastecidos y calificación con estrellas interactivas que permiten actualizar el puntaje directamente desde el detalle.'
      },
      ver_formula_ultimas_compras: {
        donde: 'Detalle del proveedor → enlace Ver fórmula.',
        que_hace:
          'Muestra las últimas 5 compras de Materia Prima/Acopio vinculadas a ese proveedor con fecha, concepto, monto total, kilogramos entregados y cálculo automático del costo por kilogramo.'
      },
      eliminar_proveedor: {
        donde: 'Detalle del proveedor → menú → Eliminar (requiere permiso de eliminación en empleados).',
        que_hace: 'Elimina definitivamente la ficha del proveedor.'
      }
    }
  },

  'Recursos Humanos': {
    modulo: 'Recursos Humanos (Personal y Organigrama)',
    descripcion_general:
      'Gestiona las cuentas y permisos del personal de la empresa, el restablecimiento de contraseñas y la estructura jerárquica interactiva de la organización (Organigrama).',
    submodulos: ['Personal', 'Organigrama'],
    reglas_generales: [
      'El acceso a los módulos y submódulos de cada empleado depende de su Cargo, mientras que acciones sensibles (Crear, Editar, Eliminar, Anular, Reemplazar, Información, Sucursales) se controlan mediante sus Permisos Adicionales.',
      'El correo de acceso del empleado se autogenera al crearlo y queda bloqueado (no editable) posteriormente; no permite correos duplicados dentro de la misma empresa.'
    ],
    acciones: {
      crear_o_editar_personal: {
        donde: 'Recursos Humanos → Personal (botón Nuevo Personal o Editar en detalle; requiere permiso de creación o edición si quien opera es empleado).',
        que_hace:
          'Solicita Nombres, Apellidos, Cargo y Sucursal obligatorios, teléfono opcional, estado Activo/Inactivo al editar y selección de Permisos Adicionales (Crear, Editar, Eliminar, Anular, Reemplazar, Información y Sucursales). Al crear genera automáticamente el correo empleado.',
        efecto_estado: 'Desactivar a un empleado impide que siga operando como personal activo sin borrar su historial.'
      },
      ver_detalle_personal: {
        que_hace:
          'Muestra estado (Activo/Inactivo), cargo, sucursal, a quién reporta según el organigrama, correo copiable, teléfono con acceso directo a WhatsApp y cantidad de permisos activos.'
      },
      resetear_contrasena: {
        donde: 'Detalle del personal → menú → Resetear contraseña.',
        que_hace:
          'Borra la contraseña actual del empleado para que pueda definir una nueva contraseña cuando vuelva a iniciar sesión con su código/correo.'
      },
      eliminar_personal: {
        donde: 'Detalle del personal → menú → Eliminar (requiere permiso de eliminación en empleados).',
        que_hace: 'Elimina los permisos del empleado y borra definitivamente su ficha de personal.'
      },
      gestionar_organigrama: {
        donde: 'Recursos Humanos → Organigrama.',
        que_hace:
          'Permite construir el árbol jerárquico agregando cuadrantes subordinados (Jerarquía hacia abajo) o en el mismo nivel (Nivel hacia los lados), asignando empleados activos o al Administrador del sistema en cada nodo.',
        guardado_y_vistas:
          'Al asignar o cambiar una persona o al eliminar un cuadrante (siempre queda al menos un nodo raíz), los cambios se guardan automáticamente en la empresa. Permite zoom y arrastre; cuando se abre en modo consulta/perfil funciona en solo lectura resaltando el nodo del usuario actual como "Tú".'
      }
    }
  },

  Balance: {
    modulo: 'Finanzas → Balance',
    descripcion_general:
      'Tablero analítico de solo consulta que resume Ingresos Totales (ventas), Egresos Totales (pagos/gastos), Total General, Deudas Pendientes, Total Ganancias, desglose por método de pago y rankings de productos y clientes para el periodo seleccionado.',
    periodos_disponibles: ['Diario', 'Semanal', 'Mensual', 'Anual', 'Personalizada'],
    reglas_calculo: [
      'Ingresos Totales: suma únicamente ventas/salidas de Almacén finalizadas dentro del periodo seleccionado (excluye anuladas).',
      'Egresos Totales: suma los gastos/pagos registrados en Finanzas → Pagos dentro del periodo seleccionado.',
      'Total General = Ingresos Totales − Egresos Totales.',
      'Deudas Pendientes: suma el saldo pendiente actual de las deudas cuya fecha de deuda corresponde al periodo seleccionado.',
      'Total Ganancias = Total General − Deudas Pendientes.',
      'Resumen por Método de Pago: calcula Ventas, Gastos y Balance (Ventas − Gastos) por separado para QR, Transferencia, Efectivo, Crédito y Otros.',
      'Rankings: muestra Top 5 Productos Más Vendidos y Top 5 Mejores Clientes del periodo (expandibles al Top 10).'
    ],
    efecto_datos: 'Ninguno: es una pantalla puramente informativa de lectura y cálculo sobre datos existentes.'
  },

  Deudas: {
    modulo: 'Finanzas → Deudas',
    descripcion_general:
      'Controla cuentas por cobrar y deudas registradas manualmente o generadas automáticamente por ventas/entregas a crédito, permitiendo editar vencimientos, registrar o revertir abonos parciales y consultar el comprobante asociado.',
    estados: ['Pendiente', 'Vencida', 'Pagada'],
    reglas_generales: [
      'Las deudas pueden crearse manualmente desde Deudas o generarse automáticamente al confirmar una salida/venta de Almacén o entrega de Pedido de Almacén con método Crédito.',
      'Si una deuda proviene automáticamente de un movimiento de salida de Almacén, su protección financiera restringe la edición (solo permite cambiar Fecha de vencimiento y Concepto) y bloquea su eliminación directa.'
    ],
    acciones: {
      crear_o_editar_deuda: {
        donde: 'Finanzas → Deudas (botón Nueva Deuda o Editar en el detalle; editar requiere permiso de actualización en empleados).',
        que_hace:
          'Al crear solicita Fecha de deuda (hoy por defecto), Fecha de vencimiento (un mes después por defecto; debe ser posterior a la fecha de deuda), Monto total mayor a 0, Concepto obligatorio y Cliente opcional. Nace en estado Pendiente con saldo pendiente igual al monto total. Al editar una deuda originada por un movimiento, solo deja modificar Fecha de vencimiento y Concepto.'
      },
      registrar_pago_parcial: {
        donde: 'Detalle de la deuda → botón Nuevo Pago (habilitado mientras el saldo pendiente sea mayor a 0).',
        que_hace:
          'Solicita fecha del abono, monto mayor a 0 (sin superar el saldo pendiente actual) y detalle opcional. Resta el monto del saldo pendiente y lo agrega al Historial de Pagos.',
        efecto_estado:
          'Si el saldo pendiente llega a 0, cambia la deuda a estado Pagada; si queda saldo restante y la fecha de vencimiento ya pasó pasa a Vencida, de lo contrario queda en Pendiente.',
        efecto_inventario_y_gastos: 'Ninguno: no afecta stock ni crea registros en Gastos/Pagos.'
      },
      eliminar_pago_parcial: {
        donde: 'Detalle de la deuda → Ver desglose y pagos → botón eliminar en el abono del Historial de Pagos.',
        que_hace:
          'Borra ese abono parcial y suma nuevamente su monto al saldo pendiente de la deuda, recalculando su estado a Pendiente (o Vencida si su fecha de vencimiento ya pasó).'
      },
      ver_movimiento_vinculado: {
        cuando: 'Disponible cuando la deuda se originó desde una salida/venta de Almacén.',
        que_hace: 'Abre el detalle del movimiento de salida asociado.'
      },
      eliminar_deuda: {
        donde: 'Detalle de la deuda → menú → Eliminar (requiere permiso de eliminación en empleados).',
        restricciones:
          'No permite eliminar manualmente una deuda vinculada a un movimiento de salida de Almacén (debe anularse ese movimiento primero para revertir deuda, abonos y stock). Si es manual, la elimina definitivamente junto con sus pagos parciales.'
      },
      exportar_deudas: {
        donde: 'Finanzas → Deudas (según permiso de exportación).',
        que_hace: 'Exporta a un archivo Excel las deudas según la búsqueda y filtros aplicados actualmente (estado, cliente, fechas y orden).'
      }
    }
  },

  'Pagos (Finanzas)': {
    modulo: 'Finanzas → Pagos (Gastos y Egresos; distinto a Damabrava → Pagos)',
    descripcion_general:
      'Registra y consulta los egresos y pagos generales del negocio (pagos manuales, pagos vinculados a entradas de inventario y gastos de compra/transporte generados al entregar pedidos de Materia Prima). No corresponde a las planillas de producción de Damabrava.',
    nota_diferenciacion:
      'Este módulo administra gastos/egresos financieros generales; el pago por mano de obra de producción se gestiona aparte en Damabrava → Pagos.',
    reglas_generales: [
      'Los pagos generados automáticamente desde una entrada de inventario (Almacén o Materia Prima) o desde la entrega de un pedido de Materia Prima tienen bloqueo de integridad: no pueden editarse ni eliminarse manualmente desde Finanzas → Pagos.'
    ],
    acciones: {
      crear_o_editar_pago: {
        donde: 'Finanzas → Pagos (botón Nuevo Pago o Editar Pago en el detalle; editar requiere permiso de actualización y ver detalle requiere permiso de información en empleados).',
        que_hace:
          'Solicita Fecha del pago, Valor mayor a 0, Concepto obligatorio, Método de pago obligatorio (Efectivo, QR, Transferencia, etc.) y Proveedor opcional.',
        restriccion_edicion:
          'No permite editar un pago si está asociado a un movimiento de entrada o pedido de acopio.'
      },
      ver_origen_vinculado: {
        que_hace:
          'Cuando el pago se originó en otro módulo, el menú del detalle muestra Ver Almacén (entrada de almacén), Ver Acopio (entrada de materia prima) o Ver Pedido (pedido de materia prima).'
      },
      eliminar_pago: {
        donde: 'Detalle del pago → menú → Eliminar (requiere permiso de eliminación en empleados).',
        restricciones:
          'Si el pago está vinculado a una entrada de Almacén/Materia Prima o a un pedido de Materia Prima, impide eliminarlo manualmente; en ese caso debe anularse el movimiento o la entrega del pedido correspondiente. Si es un gasto manual independiente, lo elimina definitivamente y deja de sumar en Egresos del Balance.'
      },
      exportar_pagos: {
        donde: 'Finanzas → Pagos (según permiso de exportación).',
        que_hace: 'Exporta a un archivo Excel los pagos/gastos según la búsqueda y filtros aplicados (método de pago, proveedor, fechas y orden).'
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
  },
  {
    clave: 'cotizaciones',
    descripcion: 'Comportamiento completo de Cotizaciones: crear desde canasta sin límite de stock, descuento automático de cliente, aprobar, anular aprobación, realizar venta desde cotización, completar, anular completado, copiar y eliminar.'
  },
  {
    clave: 'conteos',
    descripcion: 'Comportamiento completo de Conteos físicos: crear en Almacén (unidades o grupos) o Materia Prima, regla de campos vacíos e ítems > 0, consultar diferencias, reemplazar stock y eliminar conteo.'
  },
  {
    clave: 'almacen_general',
    descripcion: 'Comportamiento de Almacén General (gestión de catálogo y productos terminados): crear, editar, stock por sucursal, edición directa de stock, precios, agrupación, recetas, productos solo lectura asociados y eliminar producto.'
  },
  {
    clave: 'materia_prima',
    descripcion: 'Comportamiento de Materia Prima (gestión de insumos/acopio): crear, editar, bloqueo de cambio de unidad de medida con movimientos, stock mínimo, recetas de acopio y restricciones para eliminar.'
  },
  {
    clave: 'clientes',
    descripcion: 'Comportamiento completo de Clientes: crear/editar ficha, % descuento automático en ventas/cotizaciones, guardado de ubicación, ver deuda pendiente, exportar/importar Excel masivo y restricciones para eliminar.'
  },
  {
    clave: 'proveedores',
    descripcion: 'Comportamiento completo de Proveedores: crear/editar ficha, calificación rápida en estrellas, conteo de compras/productos, fórmula de costo por kilo de últimas 5 compras y eliminar.'
  },
  {
    clave: 'recursos_humanos',
    descripcion: 'Comportamiento completo de Recursos Humanos (Personal y Organigrama): alta/edición de empleados, correo autogenerado bloqueado, permisos adicionales, resetear contraseña, eliminar y estructura/guardado automático del Organigrama.'
  },
  {
    clave: 'balance',
    descripcion: 'Comportamiento de Finanzas → Balance: cálculo de Ingresos, Egresos, Total General, Deudas Pendientes, Total Ganancias, resumen por método de pago y rankings Top 5/Top 10 según periodo.'
  },
  {
    clave: 'deudas',
    descripcion: 'Comportamiento completo de Finanzas → Deudas: crear/editar (restricción si viene de movimiento), registrar y eliminar pagos parciales con recálculo de saldo/estado, ver movimiento vinculado, restricciones al eliminar y exportar.'
  },
  {
    clave: 'pagos_finanzas',
    descripcion: 'Comportamiento completo de Finanzas → Pagos (Gastos/Egresos, distinto a Damabrava → Pagos): registrar pagos manuales, bloqueo al editar/eliminar pagos vinculados a entradas o pedidos de acopio, ver origen y exportar.'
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

  if (normalizada === 'cotizaciones' || normalizada === 'cotizacion') {
    return {
      disponible: true,
      tema: 'Cotizaciones',
      comportamiento: { Cotizaciones: COMPORTAMIENTO_MODULOS.Cotizaciones }
    };
  }

  if (normalizada === 'conteos' || normalizada === 'conteo') {
    return {
      disponible: true,
      tema: 'Conteos',
      comportamiento: { Conteos: COMPORTAMIENTO_MODULOS.Conteos }
    };
  }

  if (normalizada === 'almacen_general' || normalizada === 'almacen') {
    return {
      disponible: true,
      tema: 'Almacén General',
      comportamiento: { 'Almacén General': COMPORTAMIENTO_MODULOS['Almacén General'] }
    };
  }

  if (normalizada === 'materia_prima' || normalizada === 'acopio') {
    return {
      disponible: true,
      tema: 'Materia Prima',
      comportamiento: { 'Materia Prima': COMPORTAMIENTO_MODULOS['Materia Prima'] }
    };
  }

  if (normalizada === 'clientes' || normalizada === 'cliente') {
    return {
      disponible: true,
      tema: 'Clientes',
      comportamiento: { Clientes: COMPORTAMIENTO_MODULOS.Clientes }
    };
  }

  if (normalizada === 'proveedores' || normalizada === 'proveedor') {
    return {
      disponible: true,
      tema: 'Proveedores',
      comportamiento: { Proveedores: COMPORTAMIENTO_MODULOS.Proveedores }
    };
  }

  if (normalizada === 'recursos_humanos' || normalizada === 'personal' || normalizada === 'organigrama') {
    return {
      disponible: true,
      tema: 'Recursos Humanos (Personal y Organigrama)',
      comportamiento: { 'Recursos Humanos': COMPORTAMIENTO_MODULOS['Recursos Humanos'] }
    };
  }

  if (normalizada === 'balance') {
    return {
      disponible: true,
      tema: 'Finanzas → Balance',
      comportamiento: { Balance: COMPORTAMIENTO_MODULOS.Balance }
    };
  }

  if (normalizada === 'deudas' || normalizada === 'deuda') {
    return {
      disponible: true,
      tema: 'Finanzas → Deudas',
      comportamiento: { Deudas: COMPORTAMIENTO_MODULOS.Deudas }
    };
  }

  if (normalizada === 'pagos_finanzas' || normalizada === 'pagos_gastos' || normalizada === 'gastos') {
    return {
      disponible: true,
      tema: 'Finanzas → Pagos (Gastos)',
      comportamiento: { 'Pagos (Finanzas)': COMPORTAMIENTO_MODULOS['Pagos (Finanzas)'] }
    };
  }

  return null;
};

module.exports = {
  COMPORTAMIENTO_MODULOS,
  TEMAS_COMPORTAMIENTO_DISPONIBLES,
  obtenerComportamientoPorClave
};