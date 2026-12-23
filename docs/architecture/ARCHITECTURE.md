# Arquitectura candidata

MP-00 define límites y garantías. Ninguna herramienta está adoptada. [Decisiones](../planning/DECISIONS.md) registra las alternativas. Se propone un monolito modular con un despliegue inicial sencillo, una base relacional y un ejecutor de tareas del mismo proyecto. Evita coordinación distribuida en pagos y emisión. Concentrar todo en una base exige acotar consultas, trabajos y conexiones.

## Límites

| Módulo | Propietario de datos y responsabilidades |
|---|---|
| Identidad | Administradores, autenticación, autorización y sesiones. Acceso denegado por defecto. |
| Negocio y contenido | Configuración pública permitida, textos de servicios, banners y galería si se aprueba CMS. |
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
- Elegir cookies de sesión con defensa CSRF o tokens con expiración y revocación según topología. Orígenes permitidos explícitos, límites por operación, protección de recuperación y permisos mínimos. El cliente Angular no decide permisos.
- Verificar tamaño, tipo real y autorización de archivos. Identificadores opacos, almacenamiento separado, derivados públicos para catálogo y comprobantes privados sin URL pública permanente. Autorizar cada lectura privada y definir borrado y retención.
- PostgreSQL para trabajos iniciales. Reclamación corta con bloqueo de filas, vencimiento, versión del intento y reintentos limitados. Separar ejecutor de HTTP lógicamente. Monitorizar retraso, errores y bloqueos. Sin microservicios, Redis, IA ni infraestructura externa aprobados.
- Angular Standalone es candidato del repositorio hermano. Validar contrato, accesibilidad móvil y SEO antes de elegir renderizado estático, servidor o cliente. No se cambia el frontend en MP-00.
