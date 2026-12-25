# Clínica Racing Team · Backend

MP-05 incorpora el catálogo comercial de productos y repuestos al CMS del taller. [Alcance V2.2](docs/planning/PROJECT_SCOPE.md) · [Estado](docs/handoff/CURRENT_STATUS.md) · [Arquitectura](docs/architecture/ARCHITECTURE.md).

## Inicio local en Windows

Node 24.x, npm 11 y PostgreSQL accesible. Probado con 18. Docker es opcional. Desde la raíz del backend, si aún no existe .env, preparar una copia local.

```powershell
npm ci
Copy-Item .env.example .env
```

Completar DB_USER y DB_PASSWORD en el archivo privado antes del arranque. No publicar .env ni utilizar credenciales productivas. El entorno del proceso prevalece sobre el archivo. Definir JWT_SECRET y OTP_SECRET distintos, ambos de 32 bytes aleatorios en hexadecimal minúsculo. Generar dos veces con `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"` en terminal privada sin grabación. Guardar únicamente en almacenamiento seguro. SMS_DAILY_LIMIT=0 mantiene cuota cerrada. No hay proveedores externos conectados. Los campos de base vacíos en las plantillas son deliberados.

- **PostgreSQL instalado.** Usar una base de desarrollo autorizada y un rol dedicado. Ajustar host, puerto y nombre en .env. Solicitar aprovisionamiento si no existe. El servidor no crea la base ni migra al iniciar.
- **Compose opcional.** Elegir un puerto libre en .env, por ejemplo DB_PORT=5433 si 5432 ya está ocupado. Usar DB_HOST=127.0.0.1. Ejecutar `docker compose up -d postgres` y comprobar `docker compose ps`. Volumen persistente crt_pg. Las variables de inicialización se aplican al volumen nuevo. No borrar volúmenes para solucionar credenciales.
- **Imagen de aplicación opcional.** `docker build -t crt-backend .` produce una imagen de ejecución sin CLI de desarrollo. Inyectar entorno en tiempo de ejecución. Dentro del contenedor usar HOST=0.0.0.0 y DB_HOST accesible desde su red, puerto interno de PostgreSQL 5432 si comparten red. No incluir archivos de secretos en el build.

```powershell
npm run db:migrate:status
npm run db:migrate
npm run dev
# Alternativa compilada tras detener el proceso de desarrollo
npm run build
npm start
```

## Variables

| Nombre                                        | Significado                                                                                                               |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| NODE_ENV                                      | development, test o production. Para comandos de prueba establecer test en el proceso antes de arrancar y usar .env.test. |
| APP_NAME, APP_VERSION                         | Nombre y versión públicos para registros.                                                                                 |
| APP_TIMEZONE, APP_CURRENCY                    | Zona horaria y código de tres letras. America/Lima y PEN son provisionales.                                               |
| HOST, PORT                                    | Interfaz y puerto HTTP, por defecto de la plantilla 127.0.0.1 y 3000.                                                     |
| API_PREFIX                                    | Prefijo versionado /api/v1. Actualizar contrato si cambia.                                                                |
| LOG_LEVEL                                     | trace, debug, info, warn, error, fatal o silent.                                                                          |
| DB_HOST, DB_PORT                              | Servidor y puerto PostgreSQL.                                                                                             |
| DB_NAME, DB_USER, DB_PASSWORD                 | Base, rol y clave del entorno. Valores obligatorios.                                                                      |
| DB_SSL                                        | Solo true o false. Con true se verifica el certificado. Usar CA confiable para conexiones remotas.                        |
| CORS_ORIGINS                                  | Orígenes exactos separados por comas, sin rutas, barra final ni comodines.                                                |
| HTTP_BODY_LIMIT                               | Límite JSON en kb o mb, ejemplo 1mb.                                                                                      |
| RATE_LIMIT_WINDOW_MS, RATE_LIMIT_MAX_REQUESTS | Ventana en ms y máximo por IP del proceso. Proxy no confiable por defecto.                                                |

## HTTP y operación

[OpenAPI 3.1](openapi.json) es estático. Sin documentación interactiva expuesta. Probar con `Invoke-RestMethod http://127.0.0.1:3000/api/v1/health/ready`.

| GET                  | Respuesta                                                   |
| -------------------- | ----------------------------------------------------------- |
| /api/v1/health       | 200, estado mínimo ok                                       |
| /api/v1/health/live  | 200, live sin consultar base                                |
| /api/v1/health/ready | 200 ready o 503 si falla la sonda PostgreSQL o supera 2,5 s |

El arranque exige conexión inicial. La respuesta exitosa contiene success, data y meta. Los errores usan success=false, error.code, error.message y requestId. Encabezado X-Request-ID generado por servidor. Cierre SIGINT o SIGTERM con tope de 10 s.

## Migraciones

Ejecutar desde fuentes con dependencias de desarrollo instaladas y destino autorizado comprobado. Umzug con SequelizeStorage puede inicializar SequelizeMeta o SeedMeta incluso al consultar estado. Sin migraciones ni semillas de ejemplo.

- `npm run db:migrate:status` muestra aplicadas y pendientes.
- `npm run db:migrate` aplica pendientes por orden de nombre.
- `npm run db:migrate:undo` revierte la última explícitamente. Requiere historial y revisión del impacto. No usar como prueba en datos existentes.
- `npm run db:seed` ejecuta semillas pendientes.

Al incorporar el primer cambio crear src/database/migrations o src/database/seeders según corresponda. Convención YYYYMMDDHHmmss-nombre.ts con exportaciones up y down que reciben context de tipo QueryInterface. Definir transacción explícita y reversibilidad. Los directorios vacíos no se versionan. No ejecutar estos comandos desde la imagen final.

## Calidad y pruebas

```powershell
npm run typecheck
npm run lint
npm run format:check
npm run test:unit
npm run test:integration
npm test
```

`npm run format` reescribe fuentes y configuración. Vitest y Supertest no necesitan un servidor ya abierto. Sin .env.test se omiten los casos PostgreSQL. Usar secretos JWT y OTP sintéticos independientes también para pruebas. Para habilitarla copiar .env.test.example a .env.test y configurar una clave sintética de un clúster aislado autorizado. Vitest usa NODE_ENV=test. Único destino admitido 127.0.0.1, puerto 55432, base clinica_racing_team_test, rol crt_test. No reutilizar la instancia de desarrollo. La suite comprueba destino y rol, requiere CREATE SCHEMA y usa un esquema aleatorio nuevo por ejecución de identidad. Usar clúster efímero. Se prueban migraciones y escrituras sintéticas dentro de ese esquema. Si el archivo existe y el destino falla, la prueba falla explícitamente. CI utiliza un servicio PostgreSQL efímero.

## Diagnóstico

- Error de arranque. Revisar variables obligatorias, puerto HTTP libre, permiso del rol y acceso a PostgreSQL. No compartir el archivo .env.
- 403 por origen. Comprobar esquema, dominio y puerto exactos del navegador.
- 413 o 429. Revisar tamaño del JSON o esperar el fin de la ventana de cuota.
- 503. Revisar latencia y pool de PostgreSQL. Liveness no acredita disponibilidad de datos.
- Base de pruebas rechazada. Revisar variables heredadas de la terminal y usar solo el destino aislado. No relajar la protección.
- CLI sin pendientes. Comprobar la versión aplicada mediante db:migrate:status antes del primer arranque.

## Bootstrap e identidad administrativa

Después de migrar, un operador autorizado con acceso local y permisos de base puede ejecutar una sola vez `npm run admin:bootstrap`. Recibe por stdin redirigido un objeto JSON UTF-8 con email, password de 12 a 128 caracteres y phone internacional opcional. No admite credenciales por argumento ni consola directa. Usar un gestor de secretos que entregue el JSON por tubería o, en PowerShell, entrada oculta para la contraseña en terminal privada.

```powershell
$credential = Get-Credential -Message 'Correo y clave nueva del propietario'
try {
  @{email=$credential.UserName; password=$credential.GetNetworkCredential().Password} |
    ConvertTo-Json -Compress | npm.cmd run admin:bootstrap
} finally { Remove-Variable credential }
```

La clave solo viaja por la tubería en memoria. No redirigir a archivo ni registrar stdin. En Windows PowerShell asegurar codificación UTF-8 para caracteres no ASCII. Se rechaza una segunda inicialización. No hay seed ni cuenta predeterminada.

Usar HTTPS, un frontend del mismo sitio y origen incluido en CORS_ORIGINS. Angular mantiene accessToken solo en memoria. En cada escritura enviar Origin del navegador y X-CRT-CSRF con valor 1, y usar withCredentials en login, renovación y cierre. En rutas privadas añadir Authorization Bearer. Sincronizar renovaciones entre pestañas. Ver [contrato](openapi.json) y [políticas](docs/architecture/BUSINESS_RULES.md).

No hay proveedor operativo. El envío solicitado no implica entrega. No existe recuperación pública efectiva hasta disponer de correo verificado y proveedor real. Si se pierde el acceso, suspender operaciones sensibles, verificar al responsable por canal independiente con doble aprobación y registrar incidencia. Un operador autorizado puede bloquear la cuenta afectada y revocar sesiones mediante el procedimiento administrativo disponible. Si se pierde el propietario, escalar al custodio de infraestructura, preservar evidencia, restaurar desde copia autorizada en entorno controlado o aprobar un procedimiento excepcional revisado para rotar credenciales, invalidar desafíos y sesiones y auditar el cambio. Nunca vaciar tablas, repetir bootstrap ni marcar canales como verificados manualmente.

## MP-03 · Configuración y medios

Aplicar `npm run db:migrate` sobre el destino autorizado. Configuración inicial vacía, versión 0. GET /api/v1/admin/settings devuelve la versión que debe acompañar los cambios en PATCH. Los objetos enviados reemplazan su campo completo. Si llega 409, releer y reconciliar antes de guardar. GET /api/v1/public/settings excluye razón social, RUC, versión e identificadores internos de configuración. Los datos de contacto son públicos por diseño. No guardar secretos en campos comerciales.

Para POST /api/v1/admin/media?purpose=branding enviar bytes directos con Content-Type image/jpeg, image/png o image/webp, encabezado opcional X-File-Name, bearer, Origin autorizado y X-CRT-CSRF. No usar multipart ni base64. Propósitos públicos branding, banner, service, gallery, product, motorcycle y prize. receipt es exclusivamente privado y administrativo. Los archivos públicos solo se muestran en /api/v1/public/media/{id}/{variant} con thumbnail, medium o large. Usar solo activos de branding disponibles para logoId y faviconId. DELETE archiva sin eliminación física. [OpenAPI](openapi.json) describe permisos, errores y parámetros.

| Variable                 |                  Valor técnico inicial revisable |
| ------------------------ | -----------------------------------------------: |
| MEDIA_BUCKET             |          vacío: sin almacenamiento en producción |
| MEDIA_CREDENTIALS_BASE64 | secreto: JSON de la cuenta de servicio en base64 |
| MEDIA_MAX_BYTES          |                                10485760 (10 MiB) |
| MEDIA_MAX_PIXELS         |                                         25000000 |
| MEDIA_MAX_DIMENSION      |                                   10000 por lado |
| MEDIA_THUMBNAIL          |                                           320 px |
| MEDIA_MEDIUM             |                                           800 px |
| MEDIA_LARGE              |                                          1600 px |
| MEDIA_QUALITY            |                                               82 |

El proveedor local usa .crt-media-development o .crt-media-test desde la raíz del backend con subdirectorios public y private fuera de cualquier webroot. Restringir permisos del sistema operativo a la cuenta de servicio. No compartir directorios entre entornos ni servirlos como estáticos. Producción devuelve 503 en operaciones de almacenamiento hasta aprobar e implementar un proveedor persistente.

`npm run media:cleanup` procesa hasta 100 registros fallidos o pendientes de más de una hora por invocación. Ejecutar manualmente desde la raíz, verificando entorno y base. Repetible. No recorre archivos desconocidos sin manifiesto, no purga archivados ni evidencias privadas que estuvieron disponibles. Sin programador automático.

## MP-04 · Publicación del taller

Ejecutar `npm run db:migrate` con el destino autorizado antes de iniciar esta versión. Se requiere la vista media_references incluso para las operaciones de archivo y limpieza de MP-03. No hay contenido precargado.

Los recursos services, banners, gallery y cms se administran en /api/v1/admin con bearer, Origin y protección CSRF existentes. Los contratos exactos de cada recurso están en [OpenAPI](openapi.json).

1. Crear con POST en la colección. Enviar content tipado y, si corresponde, images con mediaId, slot y alt. El orden del arreglo determina el orden de imágenes. En galería indicar stage para portada y adicionales. El retorno es DRAFT, versión 1.
2. Consultar la colección paginada o GET /{id}. Editar con PATCH /{id} incluyendo version. Para reordenar, enviar order y version. Los campos content e images se reemplazan completos cuando se envían. Las URL de servicios y proyectos se fijan al crear.
3. POST /{id}/publish o /{id}/unpublish y DELETE /{id} requieren un cuerpo JSON con version. DELETE archiva. Un conflicto 409 requiere releer estado y versión. Usar fechas ISO con zona en publishAt y unpublishAt. La programación funciona en las lecturas, sin tareas periódicas.
4. Verificar /api/v1/public/home, /services, /services/{slug}, /banners, /gallery, /gallery/{slug} y /cms/{key} bajo el mismo prefijo público. Listados admiten page, pageSize, q, featured y placement según corresponda. Solo administración admite status.

CMS_HTTPS_ORIGINS admite orígenes HTTPS exactos sin barra final, separados por comas. Vacío impide destinos HTTPS externos. No usa la lista CORS. Un CTA INTERNAL apunta a una ruta local y WHATSAPP deriva del número y mensaje de BusinessSettings. Sin número configurado se oculta la acción. No utilizar HTML, datos de clientes, matrículas identificables ni fotos sin autorización. Un archivo público puede verse por su URL aunque el contenido esté en borrador, fuera de vigencia o archivado.

## MP-05 · Catálogo de productos

Aplicar `npm run db:migrate` en un entorno autorizado antes de utilizar las rutas. No se cargan marcas, productos ni teléfonos. Configurar WhatsApp en los ajustes del negocio. `PUBLIC_SITE_ORIGIN` acepta un origen HTTPS sin ruta ni barra final. Si está vacío, el mensaje omite la URL. Sin teléfono se devuelve `whatsappUrl: null`.

Bajo `/api/v1/admin/products`, gestionar `/brands`, `/categories`, `/attributes` y la colección raíz. Crear marca y categoría, definir atributos y crear el borrador. Asociar una imagen principal pública de propósito product y publicar mediante POST a `/{id}/publish`. PATCH reemplaza las colecciones enviadas. PATCH, DELETE y comandos requieren la versión actual. Ante 409 volver a consultar el registro antes de editar.

GET `/api/v1/public/products` admite, por ejemplo, `?availability=OUT_OF_STOCK&featured=true&sort=priceAsc&pageSize=20`. Consultar `/brands`, `/categories` y `/{slug}` bajo esa misma ruta. Parámetros, esquemas y respuestas en [OpenAPI](openapi.json).

## MP-06 · Motocicletas

Aplicar la migración mediante `npm run db:migrate` en el entorno autorizado. Como owner, crear o elegir una marca MOTORCYCLE o BOTH en `/api/v1/admin/products/brands`. Registrar el modelo en `/api/v1/admin/motorcycles/models` y crear una unidad en `/api/v1/admin/motorcycles` con modelId. Enviar modelVersion para exigir la revisión vista. Usar slugs distintos cuando coincidan nombres. Cargar imágenes públicas de propósito motorcycle y asignar una primary antes de POST a `/{id}/publish`. Cada edición o comando requiere version. Las colecciones, details y specifications enviadas sustituyen el valor completo.

Consultar `GET /api/v1/public/motorcycles?condition=USED&maxMileage=30000&sort=yearDesc`. Las opciones se sirven en /brands, /models y /segments bajo la misma ruta. Detalle por slug. El mensaje de WhatsApp incluye la ruta propuesta `/motocicletas/{slug}` si existe PUBLIC_SITE_ORIGIN. Ver [OpenAPI](openapi.json).

## MP-07 · Búsqueda y comercio

Aplicar las migraciones antes de arrancar el backend actualizado. Bajo /api/v1/public se incorporan GET search, search/suggestions, promotions, products/{slug}/related, motorcycles/{slug}/related y POST analytics/events. Probar `GET /api/v1/public/search?q=casco&pageSize=10`. Home añade featured. Los importes son cadenas decimales. price conserva el precio habitual y effectivePrice refleja el importe vigente.

Bajo /api/v1/admin se administran promotions, search/synonyms y featured. Crear el borrador, editar con version, publicar mediante POST a /{id}/publish o retirar con /{id}/unpublish. DELETE archiva. POST products/duplicate-candidates solo devuelve advertencias. GET analytics y analytics/search-demand admiten days, page y pageSize. Consultar [OpenAPI](openapi.json).

Los clientes deben generar un UUID v4 nuevo por interacción y reutilizarlo únicamente al reintentar ese evento. Enviar solo referencias de recursos y origen permitido. Las lecturas no generan vistas automáticamente. Las métricas incluyen tráfico potencialmente automatizado y no acreditan ventas.

## MP-08 · Sorteos

Aplicar 202612230007-raffles en el entorno autorizado. La administración usa /api/v1/admin/raffles. Crear un evento con fechas ISO con zona, capacidad y numeración explícitas. Cargar la portada con propósito raffle y los medios de premios con prize. Añadir premios en /{id}/prizes, crear bases en /{id}/terms y publicar la versión elegida en /{id}/terms/{childId}/publish. Cada cambio de un hijo requiere eventVersion y devuelve la nueva versión del evento.

Enviar POST con version a /{id}/publish y luego /{id}/schedule. En la ventana de ventas, /{id}/open es obligatorio. Los comandos pause, resume, close, cancel y unpublish también exigen version. DELETE archiva. Volver a consultar ante 409. Ver [OpenAPI](openapi.json).

GET /api/v1/public/raffles admite page, pageSize, featured y state efectivo. Consultar /{slug}, /{slug}/prizes, /{slug}/terms y /{slug}/status. Calcular la cuenta regresiva con serverTime y las fechas del evento. eligible expresa condiciones actuales del evento. MP-08 no ofrece compras, cupos disponibles, pagos ni emisión.

## MP-09 · Clientes, compras y pagos manuales

Aplicar 202612230008-purchases en un entorno autorizado. No se cargan destinos de pago. Como owner crear un método en /api/v1/admin/payment-methods, habilitarlo con POST a /{id}/enable y configurar PUT /api/v1/admin/raffles/{id}/payment-methods con la versión actual del evento, métodos, requisitos y límites explícitos. Esta operación incrementa la versión del evento. Consultar GET /api/v1/public/raffles/{slug}/payment-methods antes de ofrecer la compra. La elegibilidad de MP-08 sigue describiendo la ventana del evento. La transacción verifica además política, métodos y cupos.

Las escrituras requieren Origin permitido y X-CRT-CSRF con valor 1. El registro comienza en /api/v1/customer/auth/register. La activación requiere una prueba real y el perfil. Usar Authorization con Bearer para clientes o Guest para la credencial temporal de POST /api/v1/public/raffles/{slug}/guest-session. Guardarla fuera de URLs y logs. POST /api/v1/public/raffles/{slug}/purchases recibe cantidad, UUID de bases, aceptación, clave de idempotencia y perfil solo para invitados. Reintentar con la misma credencial, clave y datos.

En /api/v1/customer/purchases/{id}/attempts se envía la imagen original como cuerpo binario y los encabezados X-Method-Id, X-Amount, X-Operation-At, X-Reference y X-Purchase-Version. Excluirlos de logs en proxies. Ver [OpenAPI](openapi.json) para consulta, cancelación, vinculación y revisión. No hay aprobación ni emisión. Correo, SMS y almacenamiento productivo siguen bloqueados.

## MP-10 · Motor de tickets

F08, F09 e INT13. Aplicar 202612230009-tickets antes de usar el backend actualizado. GET bajo /api/v1/admin/raffles/{id}/ para tickets, tickets/summary, ticket-blocks y ticket-batches con ticket.manage. Listas paginadas sin códigos visibles ni participantes. TicketEngine.replenish es interno y no se programa al arrancar. Sin ventas, entregas ni sorteos operativos.

## MP-11 · Validación de pagos y conciliación

Aplicar 202612230010-finance antes de usar el módulo. Las ocho operaciones de /api/v1/admin se documentan en OpenAPI. POST payment-movements registra una verificación humana con referencia a la fuente. GET payment-movements y payment-movements/{id} permiten localizarla. POST payments/reconcile clasifica y POST payments/approve toma la decisión. Solo approvalId no nulo confirma aprobación. GET payment-cases, POST payment-cases/{id}/resolve y GET raffles/{id}/financial-summary completan la revisión. Sin conexión bancaria ni envíos.

## MP-12 · Acceso privado y notificaciones

Aplicar 202612230011-delivery antes de usar la nueva API. Bajo /api/v1/customer, GET purchases lista compras de la cuenta. GET purchases/{id}/tickets muestra resumen y participaciones. POST access/request y access/exchange recuperan la compra de un invitado. POST purchases/{id}/resend y purchases/{id}/revoke-access gestionan avisos y permisos recuperados. Bajo /api/v1/admin, GET deliveries, deliveries/summary y deliveries/{id} requieren delivery.read. POST deliveries/{id}/retry requiere delivery.manage. Ver OpenAPI. No hay proveedor real ni ejecución programada.

## MP-13 · Sorteos y base permanente

En pgAdmin 4 abre el servidor PostgreSQL 18 local en 127.0.0.1, puerto 5432. Actualiza Databases y abre clinica_racing_team_dev → Schemas → public → Tables. Puedes usar la conexión local ya autenticada. El backend usa crt_dev. No copiar contraseñas al chat ni al repositorio.

Tras CI de main ejecutar node scripts/backup-dev.mjs, npm run db:migrate, npm run db:migrate:status y npm run db:seed. Para el primer alta local en Windows, scripts/local-access.ps1 crea únicamente la base y el rol dedicados si faltan y prepara .env.local. El respaldo valida el destino y copia la configuración a .env sin sobrescribirla. Tras importar referencias y demos, scripts/local-access.ps1 -Bootstrap solicita correo y clave de al menos 12 caracteres, ejecuta el bootstrap existente y prepara contenido de ejemplo mediante sesión local. Usar -Editorial solamente para reanudar el contenido. Ver [catálogo y comandos](docs/data/CATALOG_SOURCES.md).

El administrador usa /api/v1/admin/raffles/{id}/close y luego /closing con winner.manage. Ver OpenAPI para conciliación, segmentos, congelación, selección, evidencia externa y CSV.

## Automatizaciones (MP-14)

Scheduler y worker son procesos separados de la API y usan la misma configuración de base de datos. Requieren la migración 202612240001-automation.

```
npm run dev                    # API
npm run automation:scheduler   # planificación y recuperación de leases
npm run automation:worker      # ejecución; admite varios procesos
npm run db:backup              # respaldo local verificado (apto para el Programador de tareas)
npm run db:seed:catalog        # importación incremental del catálogo
npm test                       # pruebas en PostgreSQL aislado (127.0.0.1:55432)
```

Para programar el respaldo en Windows, crear una tarea diaria cuyo programa sea node y el argumento la ruta completa de scripts/backup-dev.mjs.

| Automatización    | Frecuencia  | Lote | Intentos | Estado inicial          | Justificación                                                        |
| ----------------- | ----------- | ---: | -------: | ----------------------- | -------------------------------------------------------------------- |
| delivery.events   | 2 min       |   20 |        5 | activa                  | Crea avisos pendientes poco después de confirmar; no envía nada.     |
| raffle.close      | 5 min       |   20 |        3 | activa                  | La venta ya se corta por horario; solo persiste el estado.           |
| purchase.expire   | 5 min       |   20 |        3 | activa                  | Libera cupo sin evidencia; la capacidad ya ignora reservas vencidas. |
| raffle.open       | 5 min       |   20 |        3 | activa                  | Retraso máximo tolerable de apertura.                                |
| ticket.refill     | 10 min      |   10 |        3 | activa                  | La aprobación repone en línea; esto es respaldo.                     |
| delivery.recover  | 10 min      |   20 |        3 | activa                  | El lease de envío dura 2 min.                                        |
| delivery.dispatch | 5 min       |   20 |        3 | deshabilitada, sensible | Sin proveedor real; sin adaptador marca los avisos como DISABLED.    |
| ticket.legacy     | solo manual |    1 |        1 | deshabilitada, sensible | Requiere cierre conciliado y autorización explícita.                 |
| integrity.audit   | 1 h         |   50 |        2 | activa                  | Lectura y registro de incidencias, sin correcciones.                 |
| media.integrity   | 24 h        |   25 |        2 | deshabilitada           | Muestra aleatoria; requiere almacenamiento local.                    |

La API administrativa está en /admin/automation (permisos automation.read y automation.manage). Habilitar una automatización sensible exige confirmSensitive y su ejecución manual exige payload.authorization.

## Conciliación, OCR y proveedores (MP-15)

PayCap está en STANDBY: no hay contrato técnico verificable, así que el adaptador declara PROVIDER_NOT_CONFIGURED, no llama a servicios externos y `PAYCAP_ENABLED` solo admite `false`. Ningún proveedor real está activo; la aprobación automática solo existe en pruebas aisladas. La aprobación manual no cambia.

El OCR local es opcional. Instale Tesseract 5 con el paquete de idioma `spa` y defina `OCR_TESSERACT_PATH` con la ruta absoluta del ejecutable; vacío lo mantiene deshabilitado. El reconocimiento real aún no se ha ejecutado en este proyecto. Las imágenes no salen del equipo. Google Vision es solo una frontera deshabilitada; Azure y AWS son alternativas documentadas.

| Automatización    | Frecuencia | Lote | Función                                     |
| ----------------- | ---------- | ---- | ------------------------------------------- |
| provider.inbox    | 60 s       | 20   | Convierte avisos verificados en movimientos |
| provider.recover  | 900 s      | 20   | Reencola fallos transitorios                |
| evidence.extract  | 120 s      | 5    | Extrae candidatos OCR de comprobantes       |
| payment.reconcile | 120 s      | 20   | Concilia y deja dudas para revisión         |

Las cuatro nacen deshabilitadas. Revisión: `/admin/reconciliation-results`, `/admin/evidence-extractions`, `/admin/provider-events` y `/admin/payment-providers`; confirmar o rechazar sigue en los endpoints de pagos existentes.

## BE-MP-16 · Operación, alertas y recuperación

API en `/admin/operations` (ver openapi.json). Lectura con automation.read, incidentes con automation.manage y recuperación con operations.recover más el permiso del dominio.

### Telegram

Deshabilitado por defecto. Para activarlo (requiere autorización del propietario): crear un bot con BotFather, añadirlo al chat administrativo, y definir en `.env` `TELEGRAM_ENABLED=true`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_IDS` (IDs numéricos separados por coma) y `TELEGRAM_MIN_SEVERITY`. Reiniciar scheduler y worker. No se aceptan comandos entrantes ni destinos por API. No registrar el token.

### Guía de recuperación

1. Consultar `/admin/operations/overview` y el incidente. Reconocerlo indica que alguien lo atiende.
2. Worker o scheduler caído: reiniciar `npm run automation:worker` y `automation:scheduler`. Los leases vencidos se reasignan solos.
3. Trabajo fallido: corregir la causa y consultar `/admin/operations/recovery/eligibility`; enviar `POST /admin/operations/recovery` con un UUID nuevo como idempotencyKey y reutilizarlo al reintentar la misma petición.
4. Envío incierto: comprobar en el proveedor que no llegó antes de enviar `confirmNotDelivered`. Si no se puede comprobar, no reenviar.
5. Automatización sensible o trabajo incierto: revisar el efecto y usar una ejecución manual autorizada.
6. Resolver el incidente con un motivo. El historial se conserva.

### OCR real

Instalar Tesseract 5 para Windows (https://tesseract-ocr.github.io/tessdoc/Installation.html) con el idioma Spanish (`spa.traineddata`), definir `OCR_TESSERACT_PATH` con la ruta absoluta de `tesseract.exe` y ejecutar con esa variable `npx vitest run tests/integration/ocr-runtime.test.ts`, que reconoce un comprobante sintético.

## BE-MP-17 · Preparación para producción

Variables nuevas: `TRUST_PROXY_HOPS` (0 sin proxy) y `RECONCILIATION_TIME_TOLERANCE_SECONDS` (0 a 300, solo revisión manual). En producción la base remota exige `DB_SSL=true`. `GET /api/v1/health/automation` responde 200 solo con scheduler y worker activos. Con la imagen compilada use `npm run start:migrate`, `start:scheduler` y `start:worker`.

Entregables: [estado final](docs/handoff/BACKEND_FINAL_STATUS.md), [producción](docs/handoff/PRODUCTION_READINESS.md), [seguridad](docs/handoff/SECURITY_AUDIT.md), [rendimiento](docs/handoff/PERFORMANCE_BASELINE.md), [operación](docs/handoff/OPERATIONS_RUNBOOK.md) e [integración frontend](docs/handoff/FRONTEND_INTEGRATION_GUIDE.md).
