# Chatbot Carlos — Documentación Técnica

> **Regla obligatoria de mantenimiento:** Antes de modificar cualquier archivo del chatbot (backend o frontend), **lee este README completo**. Al finalizar cualquier cambio, **actualiza aquí** únicamente las secciones afectadas manteniendo todo sin redundancias.

---

## 1. Arquitectura de Archivos

| Capa | Archivo | Responsabilidad |
| :--- | :--- | :--- |
| Rutas HTTP | `backend/src/modules/chatbot/chatbotRoutes.js` | Montado en `/api/chatbot` (`backend/src/index.js`). Aplica `requireAuth` y expone `GET /cuota` y `POST /`. |
| Controlador | `backend/src/modules/chatbot/chatbotController.js` | Extrae `mensaje`, `historial` (últimas 10 Q&A), `branchId`, `empresaId` y `user`. Maneja streaming SSE (`status`, `done`, `error`) con keep-alive o JSON normal, y envía registro por correo tras completar. |
| Orquestador IA | `backend/src/modules/chatbot/cerebroIA.js` | Gestiona cuota diaria cacheada, verificación gratuita del modelo, atajo por código, enrutamiento modular, clasificación LLM, guías de comportamiento, redacción final sin razonamiento oculto, conteo `consumoIA` y acciones únicas (`Ver ...`). |
| Catálogo de Módulos | `backend/src/modules/chatbot/context/modules.js` | Define módulos, submódulos, rutas, filtros permitidos (`acceptedFilters`) y métodos GET autorizados para el clasificador. |
| Motor SQL / Datos | `backend/src/modules/chatbot/context/ejecutorMetodos.js` | Ejecuta las consultas filtradas contra los módulos del backend, normaliza búsquedas con tolerancia ortográfica y adjunta `_rawMeta` no enumerable. |
| Guías Funcionales | `backend/src/modules/chatbot/context/comportamientoModulos.js` | Base de conocimiento de negocio para explicar qué ocurre al ejecutar acciones (solo módulos habilitados). |
| Servicio API (FE) | `frontend/src/services/chatbotService.js` | Consume `GET /api/chatbot/cuota` y `POST /api/chatbot` leyendo `text/event-stream` en tiempo real con fallback JSON. |
| UI Principal (FE) | `frontend/src/modules/principal/chatbot/Chatbot.jsx` | Drawer lateral (`ModalLateral`), persistencia local (máx. 10 consultas), indicador `consumoIA` en esquina superior derecha, barra de cuota, links de acción y carga diferida de modales `ViewInfo` / ubicación. |
| Estilos / Guía (FE) | `frontend/src/modules/principal/chatbot/Chatbot.module.css`<br>`frontend/src/modules/principal/chatbot/modals/ModalGuiaChatbot.jsx` | Estilos de burbujas, enlaces, barra de cuota y modal informativo de reglas de uso. |

---

## 2. Flujo Completo de Procesamiento (`POST /api/chatbot`)

```mermaid
flowchart TD
    U["Usuario escribe en Chatbot.jsx (Input bloqueado + Stop activo)"] --> SVC["chatbotService.enviarMensaje (SSE + AbortController)"]
    SVC --> CTRL["chatbotController.procesarMensaje (res.on close -> abort)"]
    CTRL --> PRE{"Pre-chequeos en CerebroIA"}
    PRE -->|"Sin KEY_OPEN_ROUTER / cuota agotada / modelo de pago"| STOP["Retorna bloqueo y alerta correo si aplica"]
    PRE -->|"OK"| ATAJO{"¿Atajo código MAV-/PA-/CA-?"}
    ATAJO -->|"Sí (salta Paso 0 y 1)"| BD
    ATAJO -->|"No"| P0["Paso 0: Pre-clasificador rápido + modulo_id (reasoning desactivado)"]
    P0 -->|"conversacion / fuera_de_tema / accion_no_permitida"| DIR0["Respuesta inmediata (~1s)"]
    P0 -->|"comportamiento"| COMP{"¿Tema en comportamientoModulos.js?"}
    COMP -->|"Sí"| P2C["Paso 2c: LLM + SYSTEM_PROMPT_COMPORTAMIENTO (reasoning desactivado)"]
    COMP -->|"No"| ND["Responde que no tiene info interna"]
    P0 -->|"datos"| P1["Paso 1: Clasificador compacto enfocado al modulo_id (reasoning bajo + fallback)"]
    P1 --> DEC{"Clasificación JSON"}
    DEC -->|"requiere_consulta = false"| DIR["Retorna respuesta_directa"]
    DEC -->|"requiere_consulta = true"| VAL{"¿metodo_id válido en METODOS_GET?"}
    VAL -->|"Sí"| BD["Paso 2: ejecutarMetodoGet (SQL filtrado + _rawMeta)"]
    BD --> P3["Paso 3: LLM + SYSTEM_PROMPT_ANALISTA (reasoning desactivado)"]
    P3 --> ACC["construirAccionesUnicas(plan, datosConsulta)"]
    ACC --> OUT["SSE done -> UI muestra texto + consumoIA + links + cuota"]
```

### 2.1 Autenticación, Streaming y Cancelación
- Todas las rutas exigen token válido (`requireAuth`).
- El controlador resuelve `branchId` (`body.branch_id || body.sucu_id || query... || req.user.sucursal_id`) y `empresaId` (`body.empresa_id || body.company_id || query... || req.user.empresa_id`).
- Si llega `stream: true`, `stream=1` o `Accept: text/event-stream`, responde por Server-Sent Events emitiendo eventos `{ type: 'status', message }` en cada etapa (`Comprobando tipo de consulta...` -> `Consultando comportamiento...` o `Analizando módulo y filtros...` -> `Abriendo módulo...` -> `Redactando respuesta final...`) y un heartbeat `: keep-alive` cada `10s` (sin timeout HTTP de socket) hasta `{ type: 'done', success: true, data }`.
- **Cancelación en tiempo real:** `chatbotController` escucha `res.on('close')` (cuando `!res.writableEnded`) y dispara un `AbortController` propagado por `signal` a las llamadas `axios` de OpenRouter en `CerebroIA`, terminando sin emitir errores ni falsas alertas de caída del modelo.
- **Registro por correo (`EmailService.sendChatbotQueryLog`):** al finalizar cualquier consulta no cancelada, `chatbotController` resuelve en segundo plano (`setImmediate`, sin añadir latencia) el usuario (`staff`/`users`), sucursal/empresa, pregunta, respuesta, modelo, consumo y duración en `ms`, enviándolo a `CORREO_ALERTA_MODELO` (`hi.hector20@gmail.com`).

### 2.2 Control de Cuota y Verificación de Modelo Gratuito (`cerebroIA.js`)
- **Modelo activo y respaldo automático:** Principal en `MODELO_OPENROUTER` (`cerebroIA.js:11`, actualmente `nvidia/nemotron-3.5-super-vl:free`) y respaldo en `MODELOS_RESPALDO_OPENROUTER` (`nvidia/nemotron-3-ultra-550b-a55b:free`). Si el modelo principal falla por timeout (`35s`), error de red, saturación (`429`/`5xx`) o deja de ser gratuito, `llamarOpenRouter` cambia automáticamente al modelo de respaldo (`45s` timeout) en la misma consulta y mantiene ese modelo durante el resto del turno. Configuración por paso: temperatura `0.1`; `max_tokens: 500` y `reasoning` desactivado en Paso 0; `2600` y `reasoning: { effort: 'low' }` en Paso 1 —con reintento automático sin reasoning si se trunca por longitud—; `2500` y `reasoning` desactivado en Paso 5c; `3200` en Paso 6 con `reasoning` desactivado para respuestas de 1 registro pequeño y `reasoning: { effort: 'low' }` para listas o payloads `> 2000` chars; cuando `registro_unico_por_orden` es `true`, Paso 6 recibe solo `registros[0]` conservando los totales agregados.
- **Cuota diaria (`obtenerCuotaDiaria`):** Límite `LIMITE_DIARIO_DEFECTO = 500` (sobre el techo remoto de la clave OpenRouter mediante `Math.min`). Sincroniza con `GET https://openrouter.ai/api/v1/key` (`free_model_daily_requests`) una vez por día UTC (o cada `5 min` al abrir `GET /cuota`); dentro de `procesarMensaje` no repite peticiones `/key`, leyendo en `0 ms` `baseRemota + llamadasDesdeBase`.
- **Consumo por respuesta (`consumoIA`):** Cada respuesta registra `{ llamadas, pasos, promptTokens, completionTokens, reasoningTokens, totalTokens }` acumulados en `llamarOpenRouter`.
- **Protección de costo (`verificarModeloGratuito`):** Consulta `GET https://openrouter.ai/api/v1/models` cada `5 min` (`CACHE_VERIFICACION_MODELO_MS`) evaluando cada modelo de `MODELOS_OPENROUTER` de forma independiente (`estadosModelos`). Si uno desaparece o `pricing.prompt !== 0` / `pricing.completion !== 0`, se bloquea ese modelo, se envía alerta por correo mediante `EmailService.sendChatbotModelAlert` a `hi.hector20@gmail.com` (cooldown `1 hora`) y continúa con el respaldo si sigue gratuito; solo detiene las consultas si todos quedan bloqueados.
- **Detección reactiva de errores HTTP:**
  - `402` / `404` o mensajes de pago/créditos insuficientes: bloquean el bot inmediatamente y envían alerta de correo.
  - `401` / `403`: envían alerta de autenticación/permisos.
  - `429` con `free-models-per-day` / `daily`: satura el contador diario al límite y detiene nuevas consultas del día.
  - `502` / `503` / `429` temporal / `ECONNABORTED` / error de red: primero activan el cambio automático al modelo de respaldo; solo si todos fallan devuelven mensaje controlado de saturación, timeout o red.

### 2.3 Atajo por Código, Paso 0 y Paso 1
- **Atajo determinístico (`detectarAtajoCodigoExacto`):** Si el mensaje contiene un código único de Movimientos Almacén, Pedidos Almacén o Cotizaciones sin verbos de comportamiento/mutación ni consulta de deuda/abono, salta Paso 0 y Paso 1 y ejecuta directo la consulta (consumiendo `1` única llamada IA en redacción).
- **Paso 0 (`construirPromptPreClasificador`):** Llamada ligera con `reasoning` desactivado (`maxTokens: 500`). Incluye personalidad e identidad de **Carlos** para responder directo a `conversacion` (saludos, despedidas, quién es y qué hace en TotalProd), y descarta `comportamiento`, `accion_no_permitida` o `fuera_de_tema` (cálculos o temas ajenos como `4 + 4`), identificando también el `modulo_id` probable cuando es `datos`.
- **Paso 1 (`construirPromptClasificador`):** Usa `compactarCatalogoParaClasificador(moduloId)` (incluye `returns` y `detailMethod` cuando está enfocado al módulo detectado, reintenta sin `reasoning` si el JSON viene truncado, cae al catálogo compacto completo si no hallara método válido y nunca devuelve JSON crudo al usuario si falla el parseo). Genera el JSON estricto:
```json
{
  "modulo_id": "string | null",
  "submodulo_id": "string | null",
  "es_comportamiento": false,
  "tema_comportamiento": "pedidos_almacen | pedidos_materia_prima | pedidos | movimientos_almacen | movimientos_materia_prima | movimientos | damabrava | null",
  "requiere_consulta": true,
  "metodo_id": "string | null",
  "incluir_detalle": false,
  "listar_productos": false,
  "consulta_unica": false,
  "registro_unico_por_orden": false,
  "solicita_ubicacion": false,
  "filtros": {},
  "respuesta_directa": ""
}
```
Reglas clave del clasificador:
1. **Alcance estricto y solo lectura:** Consultas ajenas al negocio o solicitudes de crear, editar, anular o eliminar responden directamente sin mutar ni consultar BD.
2. **Comportamiento funcional:** Preguntas sobre efectos o funcionamiento activan `es_comportamiento: true` y consultan `comportamientoModulos.js` (habilitados: **Pedidos Almacén**, **Pedidos Materia Prima**, **Movimientos Almacén**, **Movimientos Materia Prima**, **Producción Damabrava**, **Cotizaciones**, **Conteos**, **Almacén General**, **Materia Prima**, **Clientes**, **Proveedores**, **Recursos Humanos (Personal y Organigrama)**, **Balance**, **Deudas**, **Pagos (Finanzas)**).
3. **Filtros sanitizados (`limpiarFiltros`):** Solo conserva filtros declarados en `acceptedFilters` del módulo elegido.
4. **Fechas (`resolverRangoFecha` / `resolverRangoFechaConSearch`):** Zona horaria Bolivia (`-04:00`). Si no se indica fecha, aplica últimos **30 días** (excepto cuando `filtros.search` en Movimientos Almacén, Pedidos Almacén o Cotizaciones es un código exacto `esCodigoDocumento`, donde busca sin ventana de 30 días salvo fecha explícita).
5. **Productos y códigos (`search`):** En búsquedas por producto extrae palabras clave en singular. En `movimientosAlmacen.getAll`, `pedidosAlmacen.getAll` y `cotizaciones.getAll`, `prepararSearchAlmacen` conserva códigos con guion y números exactos; en `pedidosAcopio.getAll` y `movimientosAcopio.getAll`, `search` filtra únicamente por producto.
6. **Contexto conversacional (`historial`):** `Chatbot.jsx` envía las últimas `10` preguntas y respuestas vigentes del historial local (`MAX_PREGUNTAS_HISTORIAL = 10`, excluyendo bienvenida) mediante `chatbotService.enviarMensaje`. `CerebroIA` inyecta el contexto delimitado (`normalizarHistorialConversacion`) priorizando responder siempre a la última consulta actual (ya sea seguimiento con referencias previas o un tema nuevo sin relación).

---

## 3. Motor de Consultas (`ejecutorMetodos.js`)

### 3.1 Normalización, Similitud y Sugerencias
- **Texto:** `normalizarTexto` remueve diacríticos (tildes/acentos) y pasa a minúsculas; `aComodinVocalesSQL` convierte vocales en `_` para tolerar errores vocálicos o acentos en `.ilike()`.
- **Scoring (`evaluarSimilitud` + `filtrarConSugerencias`):** Evalúa coincidencia exacta, inclusión, tokens en singular y distancia de Levenshtein (`<= 1` por token de longitud `>= 4`, o `<= 2` en cadena completa de longitud `>= 5`). Si no hay `exactos`, devuelve hasta `8` nombres en `sugerencias_similares`.
- **Paginación, compactación y detalles:** `paginarDe30En30` recorre páginas de `30` registros hasta un máximo de `20` páginas (`600` filas). A la IA se envían máximo `40` registros (`LIMITE_FILAS_IA`) sin campos `null`/`undefined` (`limpiarCamposVacios`). Si `incluirDetalle` es `true`, `enriquecerConDetalles` carga subconsultas sobre los primeros `5` registros (`LIMITE_DETALLE`), adjuntando siempre el conteo (`cantidad_productos` / `cantidad_detalles` / `cantidad_registros_produccion`) e incluyendo la lista completa solo cuando `incluirProductosLista` es `true`.

### 3.2 Métodos GET Registrados (`METODOS_GET`)

| `metodo_id` | Fuente / Propósito | `incluirDetalle` | Entidad `_rawMeta` (Link UI) |
| :--- | :--- | :---: | :--- |
| `clients.getAll` | Clientes (también usado desde Ruta Comercial) con estado, ubicación y búsqueda | Deuda total pendiente (`getSaldoPendienteByCliente`) | `cliente` |
| `proveedores.getAll` | Proveedores con calificación y búsqueda tolerante | Total compras, productos y últimas 5 compras acopio | `proveedor` |
| `gastos.getUltimasComprasAcopioByProveedor` | Total y últimas 10 compras de acopio de un proveedor | No | — |
| `personal.getAll` | Empleados, cargo, sucursal, superior inmediato (organigrama), permisos y módulos asignados | No | `personal` |
| `productsAlmacen.getAll` | Stock, precios, código de barras y recetas completas (`cantidad_equivalente` + stock insumo) | No (siempre incluido) | `producto_almacen` |
| `productsAcopio.getAll` | Stock, unidad, categoría y recetas internas completas de materia prima | No (siempre incluido) | `producto_acopio` |
| `movimientosAlmacen.getAll` | Ventas/ingresos de almacén (incluye `codigo`, `numero_orden`, `cliente`) | Productos + deuda, gasto y pedidos vinculados | `movimiento_almacen` |
| `movimientosAlmacen.getTopClientesCompradores` | Top 10 mejores clientes compradores por fecha/estado (disponible en `balance`, `clientes` y `movimientos`, sin `id` expuesto) | No | — |
| `movimientosAlmacen.getTopProductosVendidos` | Top 10 productos más vendidos por fecha/estado (disponible en `balance`, `almacen` y `movimientos`, sin `id` expuesto) | No | — |
| `movimientosAlmacen.getVentasAnuales` | Resumen anual de ventas (disponible en `home` y `movimientos`) | No | — |
| `movimientosAlmacen.getResumenBalance` | Totales de ventas por método de pago en rango de fechas | No | — |
| `movimientosAcopio.getAll` | Entradas y salidas de materia prima | Gasto, pedido y consumos de receta vinculados | `movimiento_acopio` |
| `pedidosAlmacen.getAll` | Pedidos de almacén (calcula `destino` según `branchId`) | Productos + movimientos de salida/entrada vinculados | `pedido_almacen` |
| `pedidosAlmacen.getPedidosAnuales` | Resumen anual de pedidos (disponible en `home` y `pedidos`) | No | — |
| `pedidosAcopio.getAll` | Pedidos de materia prima | Pagos compra/transporte y entrada vinculada | `pedido_acopio` |
| `cotizaciones.getAll` | Cotizaciones con filtro opcional de cliente | Productos | `cotizacion` |
| `conteos.getAll` | Conteos físicos de almacén o acopio | Detalles (`sistema`, `fisico`, `diferencia`) | `conteo` |
| `gastos.getAll` | Gastos y pagos (con filtro de método y proveedor) | Origen vinculado (mov. almacén/acopio o pedido acopio) | `pago` |
| `gastos.getResumenBalance` | Resumen de gastos por método de pago | No | — |
| `gastos.getGastosAnuales` | Resumen anual de gastos (disponible en `home` y `pagos`) | No | — |
| `deudas.getAll` | Deudas de clientes/sucursales y saldo pendiente | Pagos parciales + movimiento origen vinculado | `deuda` |
| `deudas.getSaldoPendienteByCliente` | Saldo pendiente total acumulado de un cliente (disponible en `deudas` y `clientes`) | No | — |
| `deudas.getResumenBalance` | Total saldo pendiente en rango de fechas | No | — |
| `balance.resumenGeneral` | Agregado paralelo de ventas, gastos y deudas (disponible en `home` y `balance`) | No | — |
| `registrosProduccionDamabrava.getAll` | Todos los registros de verificación/producción (`solo_ingresos_parciales` opcional) | Ingresos (`getByProduccionDamabrava`) | `registro_damabrava` |
| `registrosProduccionDamabrava.getByUser` | Registros propios del usuario (`Mi Producción`, `solo_ingresos_parciales` opcional) | Ingresos (`getByProduccionDamabrava`) | `registro_damabrava` |
| `reglasProduccionDamabrava.getAll` | Reglas y tarifas de producción por producto/gramaje | No | `regla_damabrava` |
| `pagosDamabrava.getAll` | Planillas/pagos de producción Damabrava | Registros | `pago_damabrava` |

---

## 4. Redacción IA y Enlaces Únicos (`_rawMeta` -> `datos.acciones`)

1. **Privacidad técnica, concisión y seguridad:**
   - `_rawMeta` se define con `Object.defineProperty(..., { enumerable: false })`, por lo que `JSON.stringify(datosConsulta)` nunca incluye IDs internos ni campos crudos hacia el LLM.
   - `SYSTEM_PROMPT_ANALISTA` y `SYSTEM_PROMPT_COMPORTAMIENTO` prohíben exponer nombres de métodos, columnas, variables, tablas o UUIDs; permiten `**negrita**`, códigos de negocio reales (`MAV-...`, números de orden/pedido/lote), exigen moneda en **Bs.** y formato numérico con miles separados por `.` y decimales por `,`.
   - En listas generales de registros se muestran como máximo **5 elementos** junto al total real. En registros con detalle de productos (movimientos, pedidos, cotizaciones, conteos) no se enumera toda la lista cuando no se preguntó por un producto concreto: se indica la cantidad total de productos y que puede verse completo abriendo el enlace `ViewInfo` (salvo consulta puntual sobre un producto específico del registro).
2. **Regla estricta de generación de enlaces (`construirAccionesUnicas`):**
   Solo genera `datos.acciones` cuando existe un **único registro objetivo**:
   - `total_coincidencias === 1 && plan.consulta_unica !== false`, **o bien**
   - `plan.consulta_unica === true && plan.registro_unico_por_orden === true && items.length >= 1` (toma únicamente `items[0]`).
   - En consultas plurales, conteos, resúmenes o sin coincidencias devuelve `[]`.
3. **Regla de ubicación (`solicita_ubicacion`):**
   - Si `plan.solicita_ubicacion === true` y la entidad (`cliente` o `movimiento_almacen`) tiene coordenadas válidas (`hasValidUbicacion`), devuelve **únicamente** `{ tipo: 'ubicacion', label: 'Ver ubicación', icono: 'map', data: { location, description } }`.
   - Si `plan.solicita_ubicacion` es `false` (o no se pidió ubicación), devuelve **únicamente** la acción de la entidad (`Ver movimiento`, `Ver cliente`, etc.), sin añadir enlace de mapa.

---

## 5. Interfaz y Modales (`Chatbot.jsx`)

- **Persistencia (`localStorage`):** Clave `chatbot_carlos_conversacion_<employeeId || userId || 'default'>`. Conserva siempre el saludo inicial más un máximo de **10 preguntas** con sus respectivas respuestas (`MAX_PREGUNTAS_HISTORIAL = 10`); al enviar nuevas consultas se podan automáticamente las más antiguas.
- **Formato e indicador de consumo (`aiUsageInline`):** `renderizarTextoBot` convierte `**texto**` en `<strong>`, líneas `---` / `***` en `<hr>` y limpia encabezados markdown `#`. Cada respuesta muestra al lado de la fecha (antes del botón **Copiar**) el contador compacto `consultas/razonamiento` (ej. `3/250`, en gris `#999999`, con desglose completo en `title`), además de su duración en segundos enteros (`duracion`, ej. `4s`, igual que el segundero en vivo mientras piensa).
- **Bloqueo al responder y Stop (`handleDetener`):** Mientras `escribiendo` es `true`, se quita el foco al textarea (`blur()`), el `Input` queda en `readOnly` (sin borde de foco) y el botón de envío cambia a **Stop** (`iconName="stop"`, `className="btn-error"`, `tooltipAlign="end"`). El contenedor usa `overflow-x: hidden` y `min-width: 0` para evitar desplazamiento horizontal al cambiar entre **Enviar** y **Detener consulta**. Al pulsarlo, aborta el stream mediante `AbortController`, detiene el cronómetro, rehabilita el input, sincroniza cuota y muestra el aviso `Consulta detenida por el usuario.`.
- **Cuota visual:** Barra inferior con transición de color continua (`#2dbea1` -> `#f59e0b` -> `#ef4444`), porcentaje compartido de empresa y guía informativa en `ModalGuiaChatbot.jsx` indicando reinicio diario a las 8:00 p. m. (`00:00 UTC`); al llegar a `100%` deshabilita el input y envío hasta el reinicio.
- **Modales en solo lectura (`MODAL_ACCION_CONFIG`):** Los `16` componentes `ViewInfo` y `SeleccionarUbicacionModal` se cargan bajo demanda con `React.lazy` + `<Suspense>`, siempre con `showActions={false}` (y `readOnly={true}` en producto de almacén y mapa):
  - `cliente` -> `gestion/clientes/modals/ViewInfo` (`cliente`)
  - `proveedor` -> `gestion/proveedores/modals/ViewInfo` (`proveedor`)
  - `personal` -> `principal/recursos-humanos/personal/modals/ViewInfo` (`personal`)
  - `producto_almacen` -> `inventario/almacen/modals/ViewInfo` (`producto`, `readOnly`)
  - `producto_acopio` -> `inventario/materia-prima/modals/ViewInfo` (`producto`)
  - `movimiento_almacen` -> `registros-pedidos/movimientos/modals-alm/ViewInfo` (`movimiento`)
  - `movimiento_acopio` -> `registros-pedidos/movimientos/modals/ViewInfoAcopio` (`movimiento`)
  - `pedido_almacen` -> `registros-pedidos/pedidos/modals/ViewInfo` (`pedido`, `setIsOpen`)
  - `pedido_acopio` -> `registros-pedidos/pedidos/modals/ViewInfoAcopio` (`pedido`, `setIsOpen`)
  - `cotizacion` -> `registros-pedidos/cotizaciones/modals/ViewInfoCotizacion` (`cotizacion`)
  - `conteo` -> `registros-pedidos/conteos/modals/ViewInfo` (`conteo`)
  - `pago` -> `finanzas/pagos/modals/ViewInfo` (`pago`)
  - `deuda` -> `finanzas/deudas/modals/ViewInfo` (`deuda`)
  - `registro_damabrava` -> `custom-pages/damabrava/modals/ViewInfo` (`registro`)
  - `regla_damabrava` -> `custom-pages/damabrava/modals/ViewInfoReglas` (`regla`)
  - `pago_damabrava` -> `custom-pages/damabrava/modals/ViewInfoPago` (`pago`)
  - `ubicacion` -> `principal/ruta-comercial/modals/SeleccionarUbicacionModal` (`initialLocation`, `initialDescription`, `readOnly`)
