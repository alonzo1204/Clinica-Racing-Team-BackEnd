# Decisiones V2.2

APPROVED por el propietario en MP-01. El [alcance](PROJECT_SCOPE.md) resuelve las doce preguntas anteriores. Las decisiones de negocio y verificación multicanal son requisitos para fases posteriores. No autorizan implementación anticipada.

- T01–T07 APPROVED e IMPLEMENTED en la base. Node 24, npm y lockfile, ESM NodeNext, TypeScript strict, Express 5 REST /api/v1, PostgreSQL y Sequelize 6 con Umzug y tsx, Zod, OpenAPI estático, Pino, Helmet, cors, express-rate-limit, Vitest y Supertest. ESLint y Prettier para calidad. Versión exacta en package-lock.json. ESM unifica arranque y CLI. Umzug desacopla migraciones del arranque. El contrato estático requiere revisar cambios junto a las rutas.
- T08 APPROVED monolito modular y trabajos en PostgreSQL, motor en MP-14. T09 APPROVED Angular Standalone, Angular Material cuando aporte valor, diseño propio responsive, áreas pública y administrativa separadas, evaluar SSR o prerender por SEO.
- T10 IMPLEMENTED en MP-02 con JWT corto, cookie segura rotatoria, comprobación de sesión persistente, Origin y encabezado CSRF. D13 APPROVED CMS. D14 condiciones comerciales, D15 titularidad y datos, D16 permisos concretos, D17 umbrales operativos y D18 infraestructura de lanzamiento continúan pendientes en sus detalles.
- SMS_OTP, EMAIL_OTP y EMAIL_LINK son obligatorios para V1. Los proveedores no están elegidos. Futuras herramientas a evaluar sin instalar ahora incluyen Nodemailer, Sharp, ExcelJS, Full Text Search, pg_trgm, Tesseract y almacenamiento de objetos.

## 20. DECISIONES PENDIENTES

Registrar como pendientes, sin bloquear MP-01:

- Proveedor de almacenamiento de imágenes.
- Proveedor de correo transaccional.
- Proveedor SMS.
- Presupuesto de comunicaciones.
- Datos obligatorios del participante.
- Política definitiva de activación de cuentas.
- Requisitos de verificación para operaciones específicas.
- Métodos de pago.
- Reserva de capacidad durante compras.
- Reglas de pagos tardíos.
- Reembolsos.
- Tamaño de bloques de tickets.
- Formato de numeración.
- Reglas definitivas de modalidad LEGACY.
- Elegibilidad de participantes.
- Reglas de adjudicación de premios.
- Contrato técnico de PayCap.
- Configuración Telegram.
- Hosting.
- Dominios.
- Requisitos legales y comerciales aplicables a sorteos.
- Moneda y zona horaria definitivas.

No convertir propuestas en decisiones aprobadas.

No implementar reglas financieras o de adjudicación no confirmadas.

Registrar cambios con fecha, fuente, alternativa, impacto y evidencia.

## MP-02 · Decisiones de implementación

D16 tiene una matriz inicial cerrada owner, auditor y operator. Sin edición arbitraria de permisos. jose para JWT con algoritmo fijado, argon2 para hash, cookie para lectura de cabecera y libphonenumber-js para normalización internacional. Sin SDK de SMS o correo. Proveedor, remitente, origen de enlaces, presupuesto, regiones, política de conservación y pruebas de entrega real pendientes antes de V1.

## MP-03 · Decisiones implementadas

| Rol | Permisos vinculados a MP-03 |
|---|---|
| owner | business.settings.read, business.settings.manage existente, audit.read, media.read, media.manage, media.private.read |
| auditor | business.settings.read, audit.read |
| operator | media.read y media.manage públicos |

Para privados se exige permiso adicional y coincidencia de creador en cada acceso. Ningún rol recibe acceso global a evidencias de pago. Las futuras reglas del recurso propietario serán obligatorias en MP-09 y MP-11. Subida binaria autenticada para limitar bytes antes de Sharp sin dependencias multipart. Sharp es la única dependencia nueva para decodificación real y transformación. Las variantes son un conjunto fijo por activo sin ciclo de vida independiente.

PENDING proveedor de objetos, persistencia, copia y recuperación, retención de medios y auditoría, permisos operativos de base y evaluación de antimalware especializado antes de producción. Continúan pendientes correo y SMS de MP-02. Ningún proveedor contratado.

## MP-04 · Decisiones de implementación

Para service, banner, gallery y cms se incorporan permisos .read y .manage. Owner recibe ambos. Auditor y operator reciben solo .read. No se conceden permisos de edición al operador sin autorización específica. Se mantienen los permisos de medios de MP-03.

Modelo editorial compartido con validadores separados y relaciones de medios por FK para evitar duplicar estados y reglas de visibilidad. PATCH para cambios de orden e imágenes y acciones explícitas para publicar y retirar. Los slugs son estables y se normalizan al crear. Las claves institucionales pueden reutilizarse tras archivo. Los enlaces externos requieren una lista HTTPS independiente y cerrada por defecto. Contenido real, derechos de imagen, destinos externos y política de retención pendientes de aprobación. Sin dependencias nuevas.

## MP-05 · Propuestas técnicas implementadas para revisión

- Categorías de hasta cuatro niveles contando la raíz. Filtro por categoría exacta. Slugs estables. La ruta pública propuesta para compartir es `/productos/{slug}`.
- Definiciones por categoría sin herencia. Valores JSONB validados incluso en borradores. Los atributos obligatorios deben existir en productos vigentes. Tipo, unidad y opciones se protegen si hay asignaciones. Para filtrar se envían categoryId, attribute y value.
- Compatibilidad declarada por fabricante MOTORCYCLE o BOTH y modelo normalizado, con años inclusivos entre 1885 y 2100. Generación y variante opcionales. SPECIFIC requiere filas y UNIVERSAL requiere declaración explícita. UNSPECIFIED es el valor inicial. No se infiere aval del fabricante. Las filas separadas permiten sustituir texto por referencias futuras.
- Revisar con el propietario estos límites, la unicidad por contexto de referencias de fabricante y el alcance operativo de catalog.manage antes de cargar información comercial.

## MP-06 · Propuestas técnicas para revisión

- Los trece segmentos iniciales se definen en Zod y se almacenan como texto. Permitir ampliaciones mediante cambios de contrato. Años de 1885 a 2100. Rechazar intervalos superpuestos para el mismo fabricante, modelo, generación y variante normalizados.
- Ficha opcional JSONB tipada en modelo y copia por unidad. La identidad del modelo se fija al crear. Solo se editan active y specifications. No hay imágenes de ficha compartidas. Cada unidad tiene su portada, galería y SEO. Código, slug y modelo de la unidad son estables.
- Revisar límites de magnitudes, hasta 24 especificaciones extra, estados documentales y ruta /motocicletas/{slug}. Mantener visibles las unidades SOLD y UNAVAILABLE publicadas sin CTA. El archivo conserva identificadores e imágenes.

## MP-07 · Propuestas implementadas para revisión

Se aprobaron las capacidades INT03, INT04, INT06, INT07, INT08, INT10, INT11 e INT24. Quedan sujetos a revisión los siguientes criterios de D17.

- INT10 sin acumulación. Mayor prioridad, mayor ahorro y luego UUID ascendente. Categoría exacta y marcas separadas por catálogo. Próximo vencimiento dentro de siete días.
- INT06 admite MANUAL solo para marcados, AUTOMATIC sin bonificación manual e HYBRID por defecto. Pesos de 0 a 100 con valores iniciales de 50 por marca manual, 15 por novedad de 30 días, 20 por interés proporcional hasta 100 vistas en siete días y 15 por promoción. Seis resultados por defecto, máximo doce.
- INT07 pondera categoría o segmento con 4, marca con 2, condición y precio comparable dentro del 25 % con 1 cada uno. Hasta doce resultados. INT04 compara trigramas desde cuatro caracteres y limita sugerencias a diez.
- INT08 limita a 500 términos distintos diarios, hasta cuatro palabras y 48 caracteres. INT24 admite cuerpos de 1024 bytes, 60 solicitudes por minuto por IP en memoria y 100000 eventos únicos diarios globales. Validar estos umbrales, política de limpieza y capacidad del servidor antes de producción.

## MP-08 · Propuestas técnicas y decisiones pendientes

El alcance V2.2 y MP-08 autorizan eventos independientes, bases inmutables, premios, dos modalidades de tickets y dos de ganadores. INT12 separa estado persistido y cierre efectivo. Se propone congelar precio, moneda, capacidad, calendario, zona, modalidad, numeración, premios y bases al publicar el borrador. Antes de programar se puede retirar esa publicación para editar. Tras programar, ocultar el evento no descongela la configuración. Título, textos, imágenes de evento, destacado, SEO y transmisión siguen editables salvo cancelación o archivo. Revisar esta clasificación y la cancelación antes de integrar compras.

- MP-09 debe definir límites por compra, evidencia de aceptación, actividad que impide cancelar y política de cupos, reserva, expiración y concurrencia. Sustituir la ausencia actual de actividad por la consulta real dentro del bloqueo del evento.
- MP-10 debe resolver formato, rangos operativos, tamaños y reposición de bloques, LEGACY diferido o masivo, unicidad y asignación transaccional sin selección manual ni duplicación.
- MP-11 debe resolver pagos tardíos, conciliación, reembolsos y efectos sobre cupos. MP-13 determinará elegibilidad final, selección, evidencia, múltiples premios por persona y publicación. No se adoptan reglas comerciales implícitas.

## MP-09 · Propuestas y dependencias

D14 exige configuración explícita sin valores comerciales precargados. Duración técnica de 1 a 1440 minutos, 1 a 100 reservas activas por identidad y máximo por compra dentro de la capacidad. Revisar el recorte al cierre, la congelación tras la primera compra y las reglas de rechazo y corrección antes de lanzamiento. Los métodos asociados no se editan. Se pueden deshabilitar. Validar el tratamiento de compradores con reservas en curso al deshabilitar el último método.

D15 mantiene requisitos de perfil revisables y exige prueba separada de titularidad. Los datos declarados por invitados sin verificar no evitan identidades alternativas. Revisar privacidad, conservación, protección en reposo y controles contra abuso. D16 mantiene revisión y lectura de evidencia separadas. D17 reutiliza límites de Verification y añade límites HTTP para invitados, sesiones y archivos. No se conectaron proveedores.

MP-10 deberá preservar el bloqueo por evento y distinguir cupo comercial de numeración. MP-11 resolverá la aprobación, el compromiso de reserva, G04, G08, pagos tardíos y reembolsos sin duplicar oportunidades. MP-12 resolverá acceso privado definitivo y entrega tras la sesión temporal. Los estados APPROVED y CONFIRMED quedan reservados. Sin movimientos financieros, emisión ni selección de ganadores.

## MP-10 · Motor de tickets

V2.2, solicitud MP-10. F08/F09 e INT13 implementados internamente. F10 aplica al reparto automático. Validar ancho, límites operativos, tratamiento de devoluciones y condiciones finales de conciliación antes del lanzamiento. MP-12 conserva la entrega privada.

## MP-11 · Validación de pagos y conciliación

V2.2. INT16/17/19. Para pool incremental, con b tamaño de bloque, el peor caso desde vacío necesita ceil(min(capacidad, máximo+umbral+1)/b) bloques. Se exige máximo y bloque de hasta 5.000, hasta 64 bloques y 10.000 números con último bloque parcial. LEGACY mantiene segmentos de 1.000. Ante incompatibilidad se bloquean nuevas compras. Revisar configuración antes de vender, reducir la política si aún se permite o crear un evento compatible. Si hay historial, conservarlo y escalar para decisión comercial sin editar el evento publicado. Pendientes tolerancias horarias, referencias por entidad, separación de revisores, pagos tardíos, reembolsos, elegibilidad y proveedores.

## MP-12 · Acceso privado y notificaciones

V2.2. Propuestas revisables de MP-12 para F11, F12 y F15. Desafío de cinco minutos, permiso de quince minutos y reenvío con espera de cinco minutos. Avisos comerciales de compra por correo, SMS solo en el motor de desafíos. Validar plantillas, canal y presupuesto antes de producción. MP-15 debe revisar la igualdad temporal exacta de MP-11, referencias ambiguas por canal y destino y garantías del proveedor antes de habilitar conciliación automática.

## MP-13 · V2.2

Autorización expresa para desarrollo permanente y lotes incrementales. La primera revisión prioriza trazabilidad, sin importar precios externos ni simular ventas en desarrollo. E19 y E20 quedan restringidos por modalidad. Quedan por aprobar múltiples victorias, correspondencia externa, desempates, resolución de pagos tardíos, publicación de evidencia y protocolo de verificabilidad pública. No hay política de reembolsos implícita.

## MP-14 (2026-12-24)

- Cola propia en PostgreSQL, sin Redis ni dependencias nuevas.
- Frecuencias y límites: propuesta revisable de D17, descrita en README.
- Envío y emisión LEGACY deshabilitados hasta autorización.
- Catálogo lote 2: investigación externa entregada como archivos en data/catalog/mp14. Dominios en lista explícita en código; el importador no descarga nada.
- El esquema no admite disponibilidad desconocida: los productos nuevos quedan OUT_OF_STOCK, en DRAFT, con la nota "Disponibilidad y precio por confirmar".

## MP-15 (2026-12-24)

- Decisión del propietario: PayCap en STANDBY. La investigación externa del 2026-12-24 no halló API, webhooks, firmas ni sandbox públicos. No se inventa contrato; activarlo exige contrato verificado y autorización expresa.
- Tesseract local como primer adaptador; Google Vision solo como frontera sin cliente. Enviar evidencia fuera del equipo requiere aprobación expresa (incluye flujo transfronterizo, Ley 29733).
- Se conserva la igualdad exacta de fecha y hora de MP-11; una ventana de tolerancia queda pendiente de garantías de un proveedor real.
- Sin dependencias nuevas. Mercado Pago, Culqi, Telegram y OCR en la nube fuera de alcance.

## BE-MP-16 (2026-12-24)

- Backend y frontend con secuencias independientes (BE y FE-MP). Gemini no disponible: no hay dependencia de su investigación.
- Severidades INFO, WARNING, ERROR y CRITICAL; LOW, MEDIUM y HIGH se convierten a INFO, WARNING y ERROR.
- Telegram usa tablas propias de entrega porque notification_deliveries exige compra y evento de dominio. Contrato verificado el 2026-12-24 en https://core.telegram.org/bots/api y https://core.telegram.org/bots/faq (sendMessage, retry_after, un mensaje por segundo por chat y 20 por minuto en grupos). No hay entrega exactly-once.
- La salud de proveedores se deduce de resultados registrados; no se hacen sondeos ni llamadas a getMe.
- Recuperación: un efecto posiblemente duplicable exige confirmación explícita de no entrega; lo sensible y lo incierto de automatizaciones exige revisión manual.

## BE-MP-17 (2026-12-24)

- Fuente: encargo del propietario. Tolerancia horaria configurable solo para revisión manual, 0 por defecto; la automática sigue exacta. Sustituye la nota que la dejaba pendiente de un proveedor real.
- Ninguna fuente real está aprobada para liquidar: sus avisos se rechazan hasta que se apruebe una.
- Salud de automatización pública y sin detalle para monitoreo externo.
- umzug pasa a dependencia de producción porque la imagen compilada ejecuta las migraciones; override de semver bajo @rushstack/node-core-library.
- Pendiente del propietario: anulación auditada de movimientos (hoy prohibida por MP-11).

## BE-MP-18 (2026-12-24)

- Propietario, en sesión: aprobada la anulación auditada de movimientos manuales no consumidos (modifica MP-11). Sin borrado, reembolsos ni anulación de tickets. Permiso `payment.void` solo para owner.
- Propietario: Cloudflare R2 aún no aprobado. Sin adaptador ni SDK.
- Encargo: Railway, Resend, Twilio (SMS) y Uptime Kuma aprobados; aprobar no activa. PayCap en STANDBY. Telegram sin autorización de activación.
- Twilio Programmable Messaging y no Verify, para no duplicar el estado de OTP.
- Railway: servicios configurados en el panel; sin archivos de "Config as Code" (obsoleto). Migración solo en el comando previo de la API.
- Desarrollo exige base local. Sin TLS solo hacia `*.railway.internal` o local.
- Sin dependencias nuevas.
