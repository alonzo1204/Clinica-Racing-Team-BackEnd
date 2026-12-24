# Arquitectura V2.2

MP-01 implementa HTTP y conectividad. MP-02 añade identidad administrativa y contratos de verificación. Se aprueba un monolito modular con un despliegue inicial sencillo, una base relacional y un ejecutor de tareas del mismo proyecto. Evita coordinación distribuida en pagos y emisión. Concentrar todo en una base exige acotar consultas, trabajos y conexiones.

## Límites

| Módulo | Propietario de datos y responsabilidades |
|---|---|
| Identidad | Administradores, autenticación, autorización y sesiones. Acceso denegado por defecto. |
| Negocio y contenido | Configuración pública permitida, textos de servicios, banners y galería mediante CMS. |
| Medios | Ingesta, validación, referencias, clasificación, acceso y retención. |
| Catálogos | Marcas compartidas, categorías, productos y motos. Cada catálogo decide publicación y disponibilidad. |
| Eventos | Bases, precio, cupo, fechas, premios, cierre y elegibilidad. |
| Compras y pagos | Participante, importe pactado, evidencia, movimiento recibido y decisión de validación. |
| Tickets y resultados | Reserva si procede, emisión, consulta privada, ganadores y reporte de elegibles. |
| Operaciones | Auditoría, bandeja de salida, entregas, recuperación y proyecciones de lectura. |

### Flujo entre capas

1. Adaptador HTTP versionado en /api/v1. Identificador de solicitud, límites de entrada, autenticación, validación central de parámetros, consulta y cuerpo mediante esquemas con campos permitidos. Controlador delgado, sin decisiones comerciales.
2. Caso de uso con actor y datos validados. Autorizar acción, recurso y estado incluso al invocarse desde una tarea. Casos de uso reutilizables sin req/res ni modelos ORM en respuestas.
3. Dominio aplica invariantes. El caso de uso coordinador abre una transacción y la pasa a repositorios de los módulos implicados. Sin invocaciones entre controladores ni transacciones independientes dentro de la confirmación.
4. Adaptadores resuelven PostgreSQL, reloj, medios y entregas. Integraciones solo tras aprobación. Reportes con consultas propias de lectura. El frontend consume contratos públicos, nunca tablas.
5. Registrar cambio, auditoría y tarea durable junto a la operación crítica. Solo tras el commit se comunica con el exterior. Ver [datos](DATABASE.md) y [reglas](BUSINESS_RULES.md).

### Contrato propuesto

OpenAPI como contrato revisable. Elegir una fuente de esquemas para evitar discrepancias con Zod. DTO públicos separados de administrativos. Listados paginados, orden permitido y desempate estable. Fechas con zona explícita, importes exactos y moneda. Cambios incompatibles exigen estrategia de versión. Documentar códigos antes de implementar.

Errores homogéneos con code, message, requestId y detalles de campo seguros. Distinguir 400 entrada inválida, 401 falta de autenticación, 403 permiso insuficiente, 404 recurso ausente o privado, 409 conflicto de estado o idempotencia, 429 límite y 500 fallo interno. Sin trazas, SQL ni secretos al consumidor. Registrar duración, código y referencia opaca. Autorización por acción, por ejemplo publicar catálogo, validar pago, anular ticket, consultar evidencia y exportar. Auditar cambios de permisos y operaciones críticas.

### Operación y seguridad

- Validar entorno al arrancar, sin secretos de respaldo. Separar pruebas, desarrollo y producción. Verificar conexión y compatibilidad de esquema antes de aceptar tráfico. Migrar explícitamente. Cierre ordenado de HTTP y trabajos.
- JWT de acceso y cookie de renovación con defensa CSRF según MP-02. Orígenes permitidos explícitos, límites por operación, protección de recuperación y permisos mínimos. El cliente Angular no decide permisos.
- Verificar tamaño, tipo real y autorización de archivos. Identificadores opacos, almacenamiento separado, derivados públicos para catálogo y comprobantes privados sin URL pública permanente. Autorizar cada lectura privada y definir borrado y retención.
- PostgreSQL para trabajos iniciales. Reclamación corta con bloqueo de filas, vencimiento, versión del intento y reintentos limitados. Separar ejecutor de HTTP lógicamente. Monitorizar retraso, errores y bloqueos. Sin microservicios, Redis ni IA. PayCap y Telegram aprobados para fases posteriores.
- Angular Standalone es la elección del repositorio hermano. Validar contrato, accesibilidad móvil y SEO antes de elegir renderizado estático, servidor o cliente. No se cambia el frontend en MP-00.

## Base IMPLEMENTED en MP-01

src/server.ts valida entorno, verifica PostgreSQL y abre HTTP. src/app.ts construye Express sin escuchar. routes/index.ts monta modules/health con sonda inyectada. shared separa errores, middleware, validación y respuesta. Zod deposita entradas validadas en res.locals.input sin mutar query de Express 5. Reserva controladores, repositorios y adaptadores para responsabilidades reales. Futuras rutas de módulo pueden incorporar controller, service, schema, model y types con un único dueño de cada regla. Sin directorios vacíos.

El contrato estático [OpenAPI](../../openapi.json) cubre salud, administración y operaciones MP-03. Propuesta de listados con page y pageSize acotados, sort por campos permitidos, filtros tipados por módulo y desempate por ID. Logger técnico por plantilla de ruta, nunca URL cruda. La auditoría de negocio se implementó en MP-03. El limitador en memoria es por proceso. Antes de usar cookies de autenticación implementar defensa CSRF. El timeout de readiness es 2,5 s y el de apagado 10 s.

## 6. ARQUITECTURA DE IDENTIDAD Y OTP

Documentar esta arquitectura durante MP-01.

MP-02 implementa el núcleo administrativo. Clientes y participantes permanecen fuera de esta fase.

### 6.1. Separación de identidades

Contemplar:

- Identidad administrativa.
- Identidad de cliente.
- Identidad comercial del participante.
- Sesiones.
- Credenciales.
- Verificación de canales.

La autenticación administrativa y comercial deberá mantener fronteras claras de seguridad.

No compartir permisos administrativos con cuentas de clientes.

### 6.2. Motor centralizado de verificación

Diseñar conceptualmente:

```text
verification/
  VerificationService
  VerificationPolicy
  VerificationChallenge
  VerificationProvider
  EmailVerificationProvider
  SmsVerificationProvider
  WhatsAppVerificationProvider
```

Representación conceptual. El código reside en src/modules/identity y src/modules/verification.

El motor deberá ser reutilizable y desacoplado de los proveedores externos.

Contemplar proveedores que:

- Reciben códigos generados por nuestro sistema.
- Administran directamente la generación y validación de códigos.

No forzar almacenamiento local del OTP cuando el proveedor administre todo el proceso de verificación.

### 6.3. Propósitos de verificación

Contemplar:

- ACCOUNT_ACTIVATION.
- EMAIL_VERIFICATION.
- PHONE_VERIFICATION.
- PASSWORD_RESET.
- EMAIL_CHANGE.
- PHONE_CHANGE.
- GUEST_TICKET_ACCESS.
- PURCHASE_OWNERSHIP_VERIFICATION.
- SENSITIVE_OPERATION_VERIFICATION.

Cada desafío estará vinculado a:

- Identidad o contexto.
- Propósito.
- Canal.
- Destinatario.
- Vigencia.
- Estado.

Un código generado para un propósito no podrá reutilizarse para otro.

### 6.4. Modelo conceptual

Evaluar las siguientes entidades futuras:

- Admin.
- CustomerAccount.
- Participant.
- AuthSession.
- VerificationChallenge.
- VerificationAttempt.
- SecurityEvent.

VerificationChallenge podrá contemplar:

- id.
- subjectType.
- subjectId.
- purpose.
- channel.
- destination.
- secretDigest.
- providerReference.
- status.
- attempts.
- maxAttempts.
- expiresAt.
- consumedAt.
- revokedAt.
- createdAt.
- updatedAt.

Adaptar los campos según el mecanismo de verificación local o administrado por un proveedor.

Estados preliminares:

- PENDING.
- VERIFIED.
- EXPIRED.
- REVOKED.
- LOCKED.

Separar los desafíos temporales de los estados permanentes de verificación.

Contemplar:

- emailVerifiedAt.
- phoneVerifiedAt.

No crear tablas ni migraciones de identidad durante MP-01.

### 6.5. Seguridad de OTP

Documentar como requisitos obligatorios:

- Generación criptográficamente segura.
- OTP de un solo uso.
- Consumo atómico.
- Expiración.
- Protección contra fuerza bruta.
- Protección contra enumeración de cuentas.
- Rate limiting por identidad, destinatario e IP.
- Límites de reenvío.
- Invalidación de desafíos anteriores cuando corresponda.
- Comparación segura de secretos.
- Auditoría.
- Protección de datos personales.
- Enmascaramiento de correo y teléfono.
- Prevención de reutilización.
- Prevención de ataques de concurrencia.
- Protección contra SMS pumping.
- Límites de consumo y presupuesto.
- Prohibición de registrar códigos o tokens en logs.

Para OTP generados localmente utilizar HMAC con secreto dedicado.

Para enlaces de alta entropía utilizar tokens criptográficamente seguros y almacenar únicamente su digest.

No utilizar SMS como único mecanismo de seguridad para operaciones administrativas de alto riesgo.

### 6.6. Políticas iniciales propuestas

```text
OTP_LENGTH=6
OTP_EXPIRATION_SECONDS=300
OTP_MAX_ATTEMPTS=5
OTP_RESEND_COOLDOWN_SECONDS=60
OTP_MAX_RESENDS_PER_WINDOW=3
OTP_RESEND_WINDOW_SECONDS=900
EMAIL_ACTIVATION_EXPIRATION_SECONDS=86400
PASSWORD_RESET_EXPIRATION_SECONDS=900
```

Propuesta histórica. En MP-02 también el enlace de recuperación dura cinco minutos. Las variables de esta lista no se leen en ejecución.

Los límites deberán aplicarse también de manera acumulada entre reenvíos para evitar reiniciar indefinidamente los intentos.

Los administradores no podrán deshabilitar controles mínimos de seguridad.

No incorporar estas variables como requisitos obligatorios del entorno durante MP-01.

### 6.7. SMS e internacionalización

Contemplar:

- Formato telefónico E.164.
- Normalización de números.
- Validación de números internacionales.
- Código +51 preseleccionado para Perú en el frontend.
- Restricciones geográficas configurables.
- Monitoreo de entregas cuando esté disponible.
- Monitoreo de errores.
- Límites de presupuesto.
- Protección contra envíos masivos fraudulentos.

Evaluar posteriormente:

- Twilio Verify.
- Vonage Verify.
- AWS End User Messaging.
- Infobip.
- Firebase Authentication.

No seleccionar definitivamente un proveedor sin evaluar cobertura, costos, seguridad y compatibilidad en Perú.

No contratar servicios externos.

No realizar envíos reales.

No instalar SDK de proveedores durante MP-01.

### 6.8. Canales de verificación

La configuración deberá permitir habilitar y deshabilitar canales operativos sin modificar la lógica de negocio.

Los canales sin proveedor operativo deberán permanecer deshabilitados.

SMS_OTP deberá estar disponible antes del lanzamiento de V1.

No implementar verificaciones ficticias ni mecanismos de bypass.

### Criterios de aceptación de MP-02

- Expiración de OTP.
- Consumo único.
- Reenvío.
- Invalidación.
- Intentos máximos.
- Concurrencia.
- Protección contra enumeración.
- Aislamiento por propósito.
- Fallos del proveedor.
- Protección contra SMS pumping.
- Límites acumulados.
- Protección de datos sensibles.

### Implementación administrativa MP-02

JWT HS256 con issuer crt-identity, audiencia crt-admin, tipo at+jwt, duración 5 minutos y versión de sesión sid comprobada en base. JWT_SECRET y OTP_SECRET distintos de 256 bits. Argon2id con 64 MiB, tres pasadas y paralelismo 1. Token de renovación aleatorio de 32 bytes en cookie __Host-crt-refresh con Path=/, Secure, HttpOnly y SameSite=Strict. En base solo SHA-256. Cada rotación invalida también el JWT de la generación previa. Reutilización revoca toda la familia. Duración absoluta de siete días e inactividad de doce horas desde la última renovación.

La cookie se envía automáticamente. Cada escritura exige Origin exacto y X-CRT-CSRF=1, encabezado no simple que obliga a preflight entre orígenes. La política requiere frontend y API del mismo sitio. Mantener lista de orígenes confiables mínima. No protege de XSS en un origen permitido. No almacenar tokens en localStorage. El límite HTTP por IP es local al proceso y presupone proxy no confiable.

Verification admite modo local y gestionado con referencia de proveedor y señal de cancelación. EMAIL_LINK requiere modo local. El adaptador futuro formará la URL desde origen configurado de confianza, nunca Host de la solicitud. Entregar secreto al cliente mediante fragmento, eliminarlo de la navegación y enviarlo por POST. Ningún proveedor se instancia en el arranque real. Pruebas inyectan adaptadores test en memoria. SMS_OTP obligatorio para V1, todavía no operativo. Antes de habilitarlo aprobar países, coste, cuota y callbacks autenticados. Interfaz peruana futura con +51 y números E.164.

## MP-03 · Configuración, auditoría y archivos

business.routes monta lecturas públicas separadas y reutiliza el guard administrativo de identidad con sesión, CSRF, autorización y Store. Las escrituras críticas vuelven a comprobar permisos dentro de la transacción. Los listados se ordenan por created_at e id descendentes, page desde 1 y pageSize 20 por defecto, máximo 100.

AuditService registra en la transacción comercial actor o proceso, correlación, acción, recurso y cambios limitados por esquema. Instantáneas de versión, referencias, horarios, categoría y estado según corresponda. Los demás cambios indican nombres de campos, sin valores de contacto, texto libre, archivos, claves físicas ni credenciales. Sin rutas para editar o purgar. SecurityEvent mantiene los eventos de identidad. La inmutabilidad es de API, no una garantía contra administradores de PostgreSQL.

StorageProvider ofrece escritura exclusiva, lectura, retirada controlada y lectura temporal con autorización. Adaptador local solo para desarrollo y pruebas. No se publican claves físicas ni enlaces privados permanentes. Sharp comprueba firma, formato declarado, límites y decodificación. Rechaza SVG y animaciones detectadas. Rota por EXIF, retira metadatos y genera tres tamaños WebP sin ampliar. No guarda original público. El original privado no se transforma y se entrega como adjunto tras verificar permiso, creador e integridad.

El manifiesto pending y su auditoría se confirman antes de escribir. Cada objeto se relee y se contrasta su SHA-256 antes de pasar a available. Si falla se registra failed y se intenta compensación. Un fallo antes de compensar queda recuperable con la CLI. Ante pérdida o corrupción detectada en lectura el recurso deja de estar disponible. La recuperación no sustituye las copias de seguridad. No se han implementado OCR ni trabajos de MP-14.

## MP-04 · CMS del taller

modules/workshop separa esquemas Zod por tipo, escritura transaccional, consultas, proyección pública y rutas. Comparte autenticación, control de origen, permisos, Store, errores, validación y respuesta con MP-01 a MP-03. La configuración de contacto se consulta desde BusinessSettings. No se modificó el frontend ni se creó un constructor genérico de páginas.

find aplica una sola política SQL a listas, búsquedas, destacados, detalles y home. La consulta agrega imágenes ordenadas en PostgreSQL sin rondas por registro. Home utiliza una transacción de solo lectura REPEATABLE READ, una lectura de configuración, su comprobación de branding si aplica y cuatro consultas de colecciones acotadas. El DTO expone texto estructurado, datos de presentación, CTA permitido y medios válidos. Excluye actores, estado, vigencia interna, versión, almacenamiento y auditoría.

MediaService.lockPublic ordena y bloquea los UUID distintos antes de enlazarlos. Se usa también para branding. Archivo y limpieza bloquean cada medio y vuelven a consultar media_references antes de actuar. El acceso directo por URL a un medio público disponible es independiente del estado editorial. Usar el canal privado para material confidencial, nunca como imagen del CMS.

AuditService conserva listas de campos por recurso. Registra created, updated, published, unpublished y archived en la transacción de negocio. Las actualizaciones de imágenes, prioridad u orden se distinguen por metadata.fields y las instantáneas de posición, identificadores y estados. No se copian descripciones, títulos, teléfonos, enlaces ni mensajes.

## MP-05 · Catálogo

El módulo catalog separa contratos Zod, rutas, consultas y edición transaccional. Las rutas estáticas preceden al detalle por slug. Listados y detalles públicos comparten el predicado de visibilidad y agregan imágenes, referencias y compatibilidades en SQL. La paginación admite entre 1 y 100 resultados con UUID como desempate. Los filtros de precio y los órdenes monetarios usan la moneda solicitada o APP_CURRENCY. La búsqueda textual es literal.

Owner lee y gestiona mediante catalog.read y catalog.manage. Auditor solo lee mediante catalog.read. Operator conserva catalog.manage de MP-02, que habilita lectura y escritura de catálogo, incluida publicación. Los permisos de medios y ajustes siguen separados. Cada escritura revalida al actor, exige versión en registros existentes y registra la operación en AuditService. Las colecciones se auditan por producto, versión y cantidad, sin incluir textos libres.

## MP-06 · Modelos y unidades comerciales

El módulo motorcycles separa contratos Zod, rutas, consultas y edición. Reutiliza la marca de MP-05, los validadores de dinero, el enlace compartido de WhatsApp, Store y MediaService. El modelo contiene una ficha opcional. Una oferta copia sus especificaciones y versión al crearse. Los datos de identidad del modelo permanecen estables. Las compatibilidades de repuestos siguen independientes.

La vista visible_motorcycles alimenta tanto las opciones como los listados y detalles. Las imágenes se agregan en SQL. Los filtros monetarios y el orden por precio usan la moneda explícita o APP_CURRENCY. Los resultados se ordenan con UUID de desempate. Owner lee y escribe, auditor recibe motorcycle.read y operator conserva sus permisos sin acceso administrativo a motos. Auditoría transaccional de motorcycle_model y motorcycle_listing con versión, estados, precios y referencias autorizadas.

## MP-07 · Capacidades comerciales

INT04 usa búsqueda de texto completo de PostgreSQL con configuración simple, normalización de acentos españoles, coincidencias parciales, trigramas y sinónimos direccionales sin recursión. Prioriza identificadores exactos, título, prefijo, fragmento, texto completo y similitud, con desempate por tipo y UUID. Las sugerencias se limitan a marcas y modelos. Se evaluó pg_trgm por su soporte de índices de similitud. Se eligieron funciones SQL y GIN para evitar permisos de instalación y dependencias de extensión en los esquemas aislados. Medir consultas con fragmentos y catálogos grandes antes de producción.

INT10 centraliza el cálculo en commercial_price. Los catálogos públicos usan vistas con el precio vigente. commercial_cards alimenta búsqueda, destacados INT06, relacionados INT07 y campañas aplicadas. visible_workshop preserva las condiciones del CMS y agrega la ventana de promoción INT11. Home conserva la lectura consistente en una transacción. Sin procesos programados, servicios externos ni nuevas referencias a archivos.

Owner administra los tres recursos y lee analítica. Auditor recibe promotion.read para campañas y políticas, además de analytics.read. Solo owner gestiona y consulta sinónimos con search.manage. INT03 requiere catalog.manage existente. Operator conserva su matriz. AuditService registra transiciones de configuración dentro de la transacción. Las visitas públicas no producen entradas de auditoría.

## MP-08 · Eventos independientes

El módulo raffles separa rutas, contratos, editor, transiciones y consultas. Las entidades de premios tienen contenido propio. event.manage corresponde al owner y event.read al owner y auditor. Operator conserva su matriz. Los comandos críticos son explícitos. El editor revalida permisos, bloquea la fila del evento y comprueba versiones antes de modificar evento, premios o bases. Las mutaciones y AuditService comparten transacción. Los snapshots excluyen textos de bases y datos de participantes.

INT12 utiliza raffle_status con un instante UTC proporcionado por el servidor y un reloj sustituible en pruebas. Los subrecursos públicos se leen con el evento en la misma instantánea de PostgreSQL. Una publicación necesita portada pública disponible, premios activos y bases vigentes publicadas. Las rutas públicas omiten actores, configuración de bloques e historial administrativo. La ventana efectiva se comprueba al leer, sin tareas persistentes. Un futuro proceso de MP-14 podrá enviar los comandos versionados.

## MP-09 · Identidad comercial y reservas

H01–H07 separan perfil, cuenta, sesión y participación. El dominio reutiliza Argon2id, Tokens y Verification de MP-02. JWT de cinco minutos con audiencia crt-customer y cookie __Host-crt-customer-refresh Secure, HttpOnly y SameSite Strict. Rotación por familia, inactividad de 12 horas y máximo siete días. Reutilizar un refresh rotado revoca su familia. Cambiar contraseña, correo o teléfono invalida sesiones. Las verificaciones de cada canal son independientes. Las solicitudes sensibles devuelven aceptación genérica. EMAIL_LINK y EMAIL_OTP cubren activación, correo, recuperación y titularidad. SMS_OTP cubre teléfono. Cambiar el destino exige contraseña y prueba del nuevo canal.

F01 y F11 usan una credencial opaca por evento para una sola compra durante 24 horas. Solo se conserva su digest. Para vincular la compra se requiere cuenta autenticada con el correo original verificado y un desafío adicional para esa cuenta y compra. La vinculación revoca la sesión invitada y conserva la identidad histórica. No existe búsqueda pública de compras por datos personales.

El owner recibe las siete capacidades nuevas. Auditor obtiene purchase.read y payment.method.read sin acceso a perfiles, participantes ni imágenes privadas. Operator conserva permisos previos. payment.review permite consultar declaraciones, iniciar revisión y rechazar. payment.evidence.read controla la descarga administrativa de originales. La ruta de medios genérica no concede acceso a un comprobante de compra. Los clientes e invitados requieren autorización sobre la compra en cada descarga. Los registros de seguridad y auditoría usan identificadores internos y estados acotados.

## MP-10 · Motor de tickets

TicketEngine.register(tx,eventId,purchaseId,trace) exige el Store de la transacción de MP-11. Bloquear evento, compra y reserva, comprobar evidencia, aprobar intento, comprometer reserva y confirmar compra antes de llamar. El motor vuelve a verificar los estados y capacidad, bloquea pool, derecho, lote y tickets según corresponda y audita en la misma transacción. Propagar cualquier error para revertir también la aprobación. Ninguna llamada externa.

F08, F10 e INT13 usan Fisher-Yates disperso. En la posición i se elige con crypto.randomInt un índice uniforme entre i y el último inclusive. Se emite su valor y se sustituye por el de i. Las posiciones ausentes representan la identidad. Se persisten solo intercambios pendientes. Cada extracción es uniforme entre los restantes y la posición de asignación sigue la permutación global. Trabajo de generación O(k) para k extracciones más índices PostgreSQL, memoria de sorteo O(500) por inserción y hasta O(k acumulado) de intercambios. La respuesta de asignación ocupa O(units). El recuento de disponibles y las métricas recorren filas reales.

TicketEngine.replenish(tx,eventId,trace) inicializa bajo bloqueo y repone si el saldo proyectado queda en el umbral absoluto o por debajo. Último bloque parcial. Se detiene en capacidad. Propuesta de límites por operación de 64 bloques, 5.000 por bloque o compra y 10.000 generados. Un exceso requiere revertir y revisar parámetros antes de reintentar. No hay cron.

F09 crea un derecho por compra. En pruebas RECONCILING permite preparar un lote persistente de hasta 1.000 unidades de un derecho y ejecutarlo en otra transacción. El fallo conserva PENDING y el reintento utiliza el mismo UUID. COMPLETED no se reemite. Sin estado FAILED separado. La conciliación definitiva y el congelamiento requieren MP-11 y MP-13.

## MP-11 · Validación de pagos y conciliación

INT16, INT17 e INT19. Registrar el movimiento en una transacción independiente antes de conciliar. La decisión usa Store.atomic, revalida permisos y bloquea evento mediante lockOrder, compra, reserva, intento y movimiento. Bloqueos transaccionales ordenados por clave, checksum y referencia coordinan eventos distintos. La clave de decisión conserva huella de actor, acción y parámetros y la respuesta original. Cambiar parámetros exige otra clave. En conflicto de versión, releer las tres versiones. Ante fallo transitorio reintentar la misma operación.

El servicio escribe aprobación y consumo, intento APPROVED, reserva comprometida, compra CONFIRMED y TicketEngine.register. El motor vuelve a comprobar los estados y emite F08 o registra el derecho F09. Auditoría y PURCHASE_CONFIRMED se confirman juntos. Un error revierte todo ese segmento. MP-12 debe deduplicar por confirmed:<UUID de compra> y reintentar entrega sin ejecutar la aprobación. El evento contiene UUID, compra, evento, modalidad, fecha y estado PENDING. LEGACY aún requiere emisión posterior.

G13 y G16 quedan bloqueados comercialmente. MP-15 deberá autenticar el origen fuera de la transacción, autorizar fuente y política y conservar por separado el movimiento verificado. La vía automática actual exige TEST_FEED y PostgreSQL de prueba local. Ningún campo HTTP activa esa vía. No hay SDK, webhook ni llamadas externas.

## MP-12 · Acceso privado y notificaciones

F11, F12, F15 e INT17. El propietario se verifica con sesión Customer, sesión Guest vigente sin vinculación o credencial temporal Purchase. Se conserva la vinculación explícita de MP-09. Para recuperar una compra sin vincular se envían por POST el código comercial y el canal. La respuesta de solicitud es genérica. Verification utiliza GUEST_TICKET_ACCESS, el identificador interno de la compra y el destino original. El intercambio POST consume el desafío y emite 32 bytes aleatorios por 15 minutos. Solo se almacena el hash. El uso está restringido a la consulta, el reenvío y la revocación de esa compra. Un grant nuevo reemplaza al anterior. Vincular invalida su uso. Nunca poner pruebas, credenciales ni destinos en URLs. El cliente debe mantener el grant en memoria y enviar Authorization con el prefijo Purchase. Para EMAIL_LINK se requiere confirmación explícita antes del POST y no hay redirección de acceso.

MP-14 podrá invocar consumeEvents, dispatch y recoverInterrupted en src/modules/delivery/processor.ts. Procesan de 1 a 50 registros por llamada con bloqueos SKIP LOCKED. PURCHASE_CONFIRMED genera dos avisos en la misma transacción que marca el evento PROCESSED. El estado indica creación de tareas. MP-13 podrá invocar legacyReady por compra tras confirmar el último segmento y repetir la llamada al recuperar progreso. Exige derecho emitido y cantidad exacta. Cada tipo se deduplica por evento. El reenvío usa compra más UUID del solicitante y no llama al motor de tickets.

El despacho reserva un intento bajo bloqueo y libera la transacción antes del adaptador. Se confirma SENT solo ante confirmación con referencia válida. Una interrupción de más de dos minutos o respuesta incierta se registra como UNCERTAIN y bloquea el reintento de esa entrega. Consultar al proveedor por clave estable antes de decidir una nueva entrega. Sin idempotencia externa podrían existir duplicados. Un error permanente se detiene. Un error temporal admite hasta tres intentos con esperas de 5 y 10 minutos. DISABLED no consume un intento. La acción administrativa vuelve a poner en cola solo DISABLED o TEMPORARY dentro del límite. No hay scheduler ni integración externa activa.

## MP-13 · Cierre y adjudicación

E19, E20, F08, F09 y F17. Las operaciones con winner.manage se serializan por evento con la misma fila de bloqueo que compras y pagos. El cierre existente detiene ventas. reconcile expira reservas impagas según MP-09. Los intentos en revisión mantienen sus cupos. legacy ejecuta un segmento de hasta 1.000 unidades por compra en una transacción con TicketEngine. Repetir batchId y cantidad no suma números. El último segmento llama a legacyReady en la misma transacción, sin enviar mensajes.

freeze contrasta compras, reservas, aprobaciones, movimientos, derechos y emisión. Graba cabecera y ordinales desde cero, ordenados por UUID de ticket en PostgreSQL. SHA-256 hexadecimal sobre UTF-8 de pares UUID:código separados por coma, sin espacios ni salto final. El hash describe el conjunto y no prueba imparcialidad. draw usa crypto.randomInt con límite superior exclusivo y persiste la adjudicación antes de responder. El resultado queda asociado al snapshot y al premio del evento. El CSV restringido neutraliza fórmulas. El resultado público requiere COMPLETED y evento publicado, y solo incluye posición del premio, código ganador y fecha.

## Motor persistente de automatizaciones (MP-14)

Módulo src/modules/automation. PostgreSQL es la única fuente de verdad; los temporizadores solo despiertan ciclos de consulta. El scheduler planifica un trabajo por definición (índice único parcial) y avanza la siguiente ejecución sin acumular periodos atrasados. El worker adquiere con advisory lock por definición y FOR UPDATE SKIP LOCKED. Cada intento tiene un token; el lease de 30 s se renueva hasta el plazo del trabajo. Las transacciones de negocio comprueban token, lease y cancelación al inicio y antes de confirmar. No se promete exactly-once: los efectos son idempotentes y un resultado externo incierto queda UNCERTAIN sin reintento automático. Límites conocidos: un bloqueo no SQL solo se cancela de forma cooperativa; la confirmación de negocio y el cierre del trabajo son transacciones separadas.

## Proveedores, evidencia y conciliación (MP-15)

- modules/providers: registro de adaptadores, PayCap en standby, adaptador sintético que no se construye fuera de pruebas y bandeja durable. El cuerpo se autentica sobre sus bytes exactos y se guarda normalizado antes de responder 202; no se conserva el payload original.
- modules/ocr: motor Tesseract local (proceso sin shell, imagen recodificada y acotada, 30 s, salida limitada), analizador determinista y hash perceptual. Guarda valores extraídos, confianza, motor y huella, no el texto completo.
- modules/finance/auto: busca candidatos y delega toda aprobación en decide. Las explicaciones se persisten aparte y se restauran si el proceso cae tras confirmar.
- El motor de MP-14 ejecuta las cuatro tareas con transacciones protegidas por lease; no hay otro planificador.
- Migración 202612240002: provider_events, provider_event_attempts, evidence_extractions y reconciliation_results. La reversión se bloquea si existe historial.

## Control operativo y recuperación (BE-MP-16)

- modules/operations: métricas, salud, alertas Telegram, supervisión y recuperación. No hay otro planificador: un temporizador de cada proceso scheduler o worker registra latido, vigila al otro tipo, encola y envía alertas. Si ambos tipos caen no hay quien avise: requiere vigilancia externa.
- Incidentes: huella kind:reference, OPEN, ACKNOWLEDGED y RESOLVED, historial en incident_events. Reconocer no resuelve; una recurrencia reabre lo resuelto.
- Alertas: entrega durable por chat permitido, cooldown de 1 hora, límite por chat, retry_after y estado UNCERTAIN ante respuesta perdida o proceso caído.
- Recuperación: recovery_requests con clave idempotente; conserva la ejecución original y nunca aprueba pagos ni emite tickets.
- Referencia de bloqueo: https://www.postgresql.org/docs/current/explicit-locking.html
