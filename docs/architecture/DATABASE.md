# Modelo relacional preliminar

Diseño conceptual para PostgreSQL, con migración administrativa desde MP-02. Los nombres orientan responsabilidades. No crear todos los modelos en MP-01.

| Grupo | Entidades y relaciones candidatas |
|---|---|
| Administración | Admin N:M Role N:M Permission mediante asociaciones únicas para RBAC. AuditLog conserva actor interno o proceso, acción, recurso, motivo codificado, fecha y correlación. |
| Negocio | BusinessSettings agrupa datos comerciales públicos y parámetros permitidos. Banner, Service y Gallery pertenecen al CMS. Service solo describe publicidad. |
| Medios | Media clasifica visibilidad y referencia de almacenamiento. ProductImage y MotorcycleImage vinculan medios y orden con FK real. Evidencias solo mediante vínculo privado al intento de pago. |
| Catálogos | Brand 1:N Product y Motorcycle. Category 1:N Product si se aprueba categoría simple. Modelo y versión reutilizables opcionales. Compatibilidad N:M solo con datos verificados. |
| Evento | Event 1:N Prize y Purchase. Bases, precio vigente y capacidad diferenciados. No borrar en cascada historial comercial. |
| Participación | Participant 1:N Purchase. Purchase N:1 Event. Guardar cantidad, precio pactado, moneda y versión de condiciones. CustomerAccount independiente, con compra registrada o invitada. |
| Cobro | Purchase 1:N Payment como intentos completos. PaymentMethod 1:N Payment. Movimiento confirmado vinculable una sola vez. PaymentNotification prevista para conciliación. |
| Emisión | Event 1:N RaffleTicket. Un número libre carece de compra. Al asignar, Purchase 1:N RaffleTicket dentro del mismo evento. |
| Resultados | Cierre versionado con conjunto elegible. Winner referencia premio y ticket elegible de ese cierre y evento. Definir cardinalidad de suplentes antes de fijar unicidad. |
| Operación | IdempotencyRecord guarda clave, ámbito, huella y resultado mínimo. Outbox registra trabajo durable. DeliveryAttempt registra resultado por intento sin guardar el mensaje sensible. |

## Integridad y concurrencia

- PK estables, campos críticos no nulos, FK e índices de consulta. Checks de cantidad positiva, importes no negativos, fechas ordenadas y capacidad válida. Usar enteros en unidad menor o decimal exacto. Sin coma flotante para dinero.
- Unicidad de código de evento y de (evento, número) y (evento, secuencia) si se usa secuencia. FK compuesta (evento, compra) para impedir asignaciones cruzadas. Misma garantía para premio, elegibilidad y ganador.
- Índice único parcial para un único pago aceptado por compra. Movimiento externo único por origen, cuenta receptora e identificador estable según contrato del proveedor. Conservar identidad consumida al revertir, no reasignar silenciosamente. Diferenciar ID de aviso del ID real del movimiento.
- Clave de idempotencia única por actor o sesión de invitado, operación y clave. Misma huella devuelve el resultado previo autorizado. Cuerpo distinto produce conflicto. La clave no sustituye restricciones del negocio.
- Serializar cambios de cupo bloqueando primero evento y después compra, intento y números en orden estable. Releer elegibilidad bajo bloqueo. Asignar la cantidad exacta o revertir todo. Un check de fila no impone límites agregados. Controlar capacidad con contador condicional o cálculo bajo el mismo bloqueo. Probar contención antes de optimizar.
- Confirmación, adjudicación o derecho diferido, auditoría y salida durable forman una unidad atómica. Ante interbloqueo o conflicto transitorio reintentar la unidad completa con límites e idempotencia. No ejecutar llamadas externas bajo bloqueo.
- Índices candidatos por evento y estado, compra y fecha, números libres, tareas vencidas y auditoría por recurso. Validar con consultas y volúmenes reales antes de añadir índices adicionales.

## Trabajos y evolución

Un consumidor reclama lotes en transacción corta, por ejemplo con SKIP LOCKED para tareas, fija propietario, versión y vencimiento y confirma antes de trabajar. Solo el intento vigente puede finalizar. Recuperar concesiones caducadas, aplicar espera creciente y derivar fallos agotados a revisión. Entrega al menos una vez. Usar clave de efecto con el proveedor si la admite y conciliar respuestas ambiguas antes de reenviar.

Migraciones versionadas y revisadas, sin sincronización destructiva al arrancar. Separar permisos de migración y aplicación. Planificar cambios compatibles, relleno controlado y reversión o corrección hacia delante. Probar desde base vacía y versión anterior en PostgreSQL aislado. Definir retención, objetivo de pérdida admisible y plazo de recuperación antes de producción. Ensayar restauración de datos y medios privados.

## Convenciones V2.2

MP-01 implementa conexión y comandos con Sequelize y Umzug. Solo los comandos explícitos pueden inicializar tablas técnicas SequelizeMeta y SeedMeta. Ningún modelo de dominio creado. Tablas plurales y columnas snake_case, claves foráneas con sufijo _id, instantes timestamptz en UTC, estados con transiciones del dominio y restricciones, índices sobre FK consultadas. Usar archived_at para retirar publicaciones conservando historial. Evitar borrado en cascada de evidencia y auditoría.

Propuesta de bigint interno por índices y uniones compactos, serializado sin pérdida como cadena si excede la precisión de JS. UUID público aleatorio para evitar exponer secuencias, con autorización en cada acceso. Valorar una única PK UUID si simplifica integraciones a cambio de índices más grandes. Importes pendientes de decisión entre unidades mínimas enteras con escala por moneda y numeric exacto con política de redondeo explícita. No usar float.

Nombres conceptuales adicionales. CustomerAccount y AuthSession separados de Admin y Participant. VerificationChallenge tiene VerificationAttempt y SecurityEvent según el [diseño de identidad](ARCHITECTURE.md). MediaAsset concreta Media. ProductCompatibility relaciona repuesto y versión de moto, MotorcycleSpecification agrupa especificaciones. Job procesa trabajo durable, OutboxMessage representa salida comprometida, Notification registra entregas, IntegrationEvent deduplica entradas y ReconciliationRecord vincula evidencia con decisión de pago. MP-02 implementa solo las entidades administrativas descritas abajo.

## Migración 202612230001-admin-identity

admins usa UUID, correo normalizado único, teléfono único y fechas de verificación independientes. roles y permissions se unen mediante role_permissions y admin_roles con PK compuestas y FK. auth_sessions guarda generaciones con digest único e índice parcial de una generación actual por familia. Bloquear primero administrador y luego sesión al renovar. Un replay se registra y confirma antes del rechazo.

verification_challenges asocia sujeto lógico con espacio de nombres, propósito, canal, huellas HMAC de destino e IP, entrega y vencimiento. Índice único parcial de pendiente por sujeto y propósito e índices temporales por sujeto, destino, fuente y canal. Bloqueos transaccionales consultivos ordenados para cuotas y FOR UPDATE para consumo. security_events guarda referencias, actor opcional y metadatos mínimos. Índices por actor, tiempo e IP seudonimizada. Restringir borrado al nivel de permisos operativos. Down solo para esquema recién inicializado, se detiene ante cuentas, eventos o desafíos. Sin borrado automático de evidencias.

## Migración 202612230002-business-media

business_settings tiene UUID y fila única con versión para control optimista, columnas tipadas de negocio, horarios, ubicación, redes, teléfonos y SEO JSONB validados con Zod. logo_id y favicon_id referencian media_assets. PATCH bloquea la fila y verifica versión y recursos de branding en orden determinista. Archivo y limpieza bloquean cada activo y comprueban referencias vigentes. MP-04 centraliza las comprobaciones de propietarios en media_references.

media_assets utiliza UUID externo y clave física UUID distinta y única. Clasificación y propósito vinculados por restricciones. Derivados en variants JSONB con dimensiones, bytes y checksum. Fechas UTC de creación, disponibilidad, edición, archivo y limpieza. Índices por orden de publicación, autor y limpieza pendiente. La baja lógica es archived.

audit_logs tiene FK de administrador o proceso excluyentes, correlación UUID, estados filtrados, motivo codificado e índices por fecha, actor, recurso y acción. No hay retención automática. La reversión explícita retira únicamente permisos de MP-03 y se bloquea con medios, auditoría o configuración modificada. La migración de MP-02 permanece intacta.

## Migración 202612230003-workshop-cms

workshop_entries reúne el ciclo editorial común en una tabla con discriminador restringido service, banner, gallery o cms. Cada tipo exige un contrato JSONB de contenido distinto en Zod. UUID, creador y editor con FK a admins, estado y archivado coherentes, orden, prioridad, destacado, fechas timestamptz y versión positiva. Slug único por tipo incluso después de archivar. Clave institucional única entre filas no archivadas. Índices de orden y publicación. No se crean tablas de motos, marcas, productos ni operaciones del taller.

workshop_images enlaza mediante FK real cada entrada con media_assets. Posición por entrada, texto alternativo, slot y etapa opcional del proyecto. Restricción de slots únicos salvo additional. La vista media_references reúne logo, favicon y todos los enlaces de workshop_images. Para el próximo propietario añadir su FK, índice y rama UNION ALL en una nueva migración y reutilizar el bloqueo de medios. No usar IDs polimórficos sin FK.

La escritura bloquea actor y entrada, contrasta versión y valida los medios por UUID en orden estable. El reemplazo de enlaces, la entrada y AuditLog se confirman juntos. Los enlaces archivados siguen protegidos. La reversión se niega si existen entradas o auditorías de estos tipos y elimina solo las asignaciones incorporadas por MP-04.

## MP-05 · Persistencia comercial

La migración 202612230004-product-catalog crea brands, product_categories, product_attribute_definitions, products, product_images, product_identifiers y product_compatibilities. Las colecciones dependen de la versión y el ciclo de vida del producto. Los atributos JSONB tienen índice GIN. Los precios NUMERIC(14,2) salen como texto. Las fechas usan timestamptz. La vista recursiva visible_product_categories excluye ramas ocultas.

El bloqueo asesor transaccional 2026122304 es exclusivo para marcas, categorías y definiciones, compartido para productos. Tras bloquear la fila se relee su versión. El editor valida jerarquías y atributos, por lo que las escrituras directas fuera del módulo podrían omitir reglas. MediaService bloquea activos en orden estable. media_references incluye logos, imágenes de categoría, galería y SEO incluso tras archivar. La reversión restaura la vista previa y retira catalog.read únicamente si no hay datos ni historial del catálogo.

## MP-06 · Migración 202612230005-motorcycles

motorcycle_models referencia brands. El bloqueo asesor 2026122304 de MP-05 serializa modelos y marcas. El editor compara rangos inclusivos y una clave normalizada. Un trigger bloquea archivado o clasificación incompatible de fabricantes referenciados. motorcycle_listings referencia un modelo y conserva model_version y specifications JSONB como copia inmutable. details agrupa datos comerciales validados. Precios NUMERIC(14,2) serializados como cadenas, tiempos timestamptz e índices de modelo, fecha y precio.

motorcycle_images vincula por FK la unidad y media_assets. Los archivos permanecen protegidos tras archivar. media_references añade estas asociaciones sobre la vista previa renombrada. El rollback restaura la vista y retira los permisos incorporados solo sin modelos ni historial del módulo. La aplicación valida la ficha, la clasificación y los años dentro de la transacción. Evitar escrituras SQL directas.

## MP-07 · Migración 202612230006-commerce

promotions valida un único destino con cinco FK alternativas y una referencia opcional única a workshop_entries de tipo banner validada al escribir. Descuentos NUMERIC(14,2). search_synonyms admite un reemplazo publicado por término. featured_policies permite una sola política publicada. Estados, versiones y ventanas con timestamptz. El rollback se bloquea con datos o historial. No se alteran migraciones publicadas.

INT24 agrega por día UTC, tipo, origen y FK en commercial_daily. commercial_dedup separa UUID y vencimiento de la interacción. commercial_quota acota admisiones diarias. La operación es atómica. INT08 almacena solo conteo, día, término permitido y última aparición en search_demand. Los índices GIN cubren títulos y resúmenes de ofertas, además de trigramas de título. El checksum indexado permite comparar imágenes públicas de producto sin procesarlas otra vez.

La deduplicación lógica dura 24 horas. Los registros vencidos permanecen físicamente hasta una limpieza autorizada. Propuesta pendiente de aprobación para eliminar UUID vencidos, conservar cuotas 90 días y agregados 180 días. No se activa eliminación automática. Vigilar crecimiento antes de abrir tráfico público.

## MP-08 · 202612230007-raffles

raffle_events usa UUID, código y slug únicos, versión, fechas timestamptz e índices de publicación, apertura y cierre. Precio y valor referencial usan NUMERIC(14,2) y salen como texto. Capacidad y numeración son independientes de la materialización. raffle_prizes reserva cada posición activa por evento. raffle_event_images y raffle_prize_images tienen FK y orden. media_references incluye incluso vínculos archivados. Se añade el propósito público raffle y se reutiliza prize.

raffle_terms_versions conserva revisiones correlativas por evento. El hash SHA-256 hexadecimal se calcula en UTF-8 sobre JSON.stringify de title y content, en ese orden, con secciones heading y body normalizadas por Zod. La FK compuesta impide elegir bases ajenas. La única actualización de bases permitida es su publicación inicial. Triggers protegen configuración congelada, premios, imágenes de premios y revisiones. El rollback se niega ante eventos, medios raffle o historial y restaura la vista y los propósitos anteriores solo en vacío.

MP-09 deberá bloquear la fila del evento antes de comprobar reloj, elegibilidad, actividad y cupos de forma atómica. Conservar el UUID y hash de las bases aceptadas junto con la revisión comercial. No hay métricas de venta ni tablas financieras en esta migración.

## MP-09 · 202612230008-purchases

customers, customer_accounts, customer_auth_sessions y guest_sessions separan identidad y autenticación. participants garantiza unicidad por evento y cliente. purchases conserva el precio NUMERIC(14,2), total generado NUMERIC(24,2), revisiones del evento y política, versión exacta de bases por FK compuesta, aceptación y vencimiento UTC. purchase_reservations conserva liberación o compromiso. purchase_policies y raffle_payment_methods se congelan tras la primera compra. payment_methods inicia deshabilitado. payment_attempts conserva destino, operación declarada y evidencia. Un índice parcial admite un único intento pendiente de revisión o aprobado por compra. FK compuestas comprueban evento, participante, importe, moneda y propiedad de la evidencia.

El orden de escritura empieza por el evento con FOR UPDATE y luego toma el reloj del servidor. Se comprueba el actor y la clave de idempotencia, la elegibilidad de raffle_status, bases, configuración y métodos habilitados. Se liberan reservas vencidas sin intento revisable antes de comprobar capacidad e identidad. Compra, reserva y auditoría se confirman juntas. Los lectores descuentan vencimientos efectivos sin depender de limpieza. POST /admin/raffles/{id}/expire-reservations permite repetir la limpieza. El rollback rechaza datos, desafíos o historial del dominio.

El original se prepara fuera de la transacción de compra. MediaService registra previamente un manifiesto pendiente, decodifica con Sharp, conserva bytes y verifica checksum. La transacción vuelve a autorizar y vincula el intento al activo. Ante fallo se marca y limpia el huérfano con el mecanismo de MP-03. media_references protege receipt y payment_qr. El QR público es exclusivamente un destino comercial.

## MP-10 · Motor de tickets

202612230009-tickets conserva eventos existentes. raffle_ticket_pools guarda el cursor, ticket_swaps la permutación dispersa, raffle_ticket_blocks el historial y raffle_tickets cada posición, número y código únicos por evento. FK compuesta a compra, participante, evento y unidades más ordinal único entre 1 y units impiden exceso. Triggers protegen rango, aprobación e inmutabilidad. ticket_entitlements y ticket_generation_batches conservan progreso LEGACY. La reversión rechaza historial o anchos configurados.

## MP-11 · Validación de pagos y conciliación

202612230010-finance agrega payment_movements, payment_approvals, payment_decisions, payment_reconciliation_cases y domain_events. FK compuestas vinculan importes, moneda, método, movimiento e intento de la compra. Unicidad por compra, movimiento, intento, referencia con ámbito y checksum aprobado. payment_decisions conserva también reintentos negativos. Reversión protegida con movimientos o permisos delegados. Solo owner recibe finance.read, payment.verify, payment.reconcile y payment.approve. payment.review y payment.evidence.read siguen separados.

## MP-12 · Acceso privado y notificaciones

202612230011-delivery crea purchase_access_grants, notification_deliveries y notification_attempts. Una FK compuesta exige correspondencia entre compra y domain_events. Hay una credencial activa por compra, una clave única por aviso y un ordinal por intento. Se conservan estados y tiempos UTC. No se copian destinos, cuerpos ni secretos a las entregas. Los errores se clasifican sin conservar mensajes del proveedor. La reversión rechaza historial o permisos delegados. Solo owner recibe delivery.read y delivery.manage inicialmente.

## MP-13 · PostgreSQL permanente

202612230012-closing añade raffle_snapshots, raffle_eligible, raffle_results, raffle_closing_log y catalog_origins. Claves compuestas restringen ticket y premio al evento. Triggers protegen snapshot, resultados, emisión y estados finales. La reversión se rechaza si hay historial. El importador reutiliza validaciones, normalización, bloqueos de catálogo, MediaService y auditoría. Una transacción por referencia registra recurso y procedencia. Una clave existente se conserva y un conflicto con un registro manual detiene la carga.

Desarrollo local PostgreSQL 18 en 127.0.0.1:5432, base clinica_racing_team_dev, propietario crt_dev sin privilegios globales de administración. Pruebas únicamente en clinica_racing_team_test con puerto cliente 55432. Antes de migrar, node scripts/backup-dev.mjs comprueba base, propietario, codificación, esquema y conexión, crea un archivo de pg_dump en CRT-Backups del perfil local y comprueba su índice con pg_restore --list. No equivale a un ensayo de restauración. Proteger el directorio y definir retención. Nunca restaurar automáticamente.

## Migración 202612240001-automation

Aditiva. Tablas automation_definitions (10 filas semilla), automation_jobs, automation_runs, automation_commands y automation_incidents; permisos automation.read (owner, auditor) y automation.manage (owner). La reversión se rechaza si existe historial.

## Migración 202612240003-operations

Aditiva salvo la conversión de severidades. Amplía automation_incidents y crea incident_events, automation_processes, recovery_requests, alert_deliveries y alert_attempts (81 tablas), el permiso operations.recover (solo owner) e índices de consulta. La reversión restaura las severidades y se bloquea si existe historial operativo.

## BE-MP-17 · Migración 202612240004

`payment_movements.scope` (proveedor, o canal en registros manuales) reemplaza la unicidad `(source, external_id)` por `(source, scope, external_id)`. Índice `automation_job_recent` para el historial de trabajos. La reversión se bloquea si hay identificadores repetidos entre ámbitos.
