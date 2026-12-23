# Registro de decisiones

MP-00 · 2026-12-23. Fuente vigente del alcance — encargo MP-00 y [maestro](../../PROYECTO-CLINICA-RACING-TEAM.md). Estado de todas las elecciones técnicas de esta tabla — **Pendiente de decisión**. No se ha verificado compatibilidad de versiones ni ejecutado herramientas. Las incompatibilidades descritas son riesgos de integración que debe resolver la fase indicada.

| ID | Candidata y beneficio | Alternativa y condición de aceptación |
|---|---|---|
| T01 | Node.js y TypeScript strict para contratos comprobables | JavaScript con comprobación de tipos u otro runtime. Fijar versión soportada, gestor, lockfile y una estrategia ESM o CommonJS común a ejecución, migraciones y pruebas. |
| T02 | Express 5 y REST /api/v1 por sencillez y continuidad | Fastify. Revisar sintaxis de rutas, tipos y errores asíncronos antes de trasladar patrones de Express 4. No copiar middlewares sin validación. |
| T03 | PostgreSQL por restricciones, bloqueos y tareas transaccionales | Otro motor exigiría rediseñar índices parciales y reclamación de trabajos. SQLite no demuestra concurrencia de PostgreSQL. Fijar versión y aislamiento local y de pruebas. |
| T04 | Sequelize y migraciones versionadas por experiencia anterior | SQL tipado o gestor de migraciones separado. Alinear ORM, driver, ejecutor y módulos. Probar tipos de decimales, fechas y paso explícito de transacciones. Permitir SQL revisado para constraints avanzadas. |
| T05 | Zod y OpenAPI para validación y contrato | JSON Schema y validador compatible o contrato primero. Evitar doble fuente. Transformaciones y refinamientos pueden no reflejarse en el esquema publicado. Validar ejemplos y DTO. |
| T06 | Pino para registros estructurados | Otra biblioteca con filtrado. Acordar lista mínima y comprobar exclusión de cabeceras, cuerpos, errores privados y secretos. |
| T07 | Vitest y Supertest para pruebas de dominio y HTTP | node:test y cliente HTTP. Verificar módulos, alias, arranque sin puerto fijo y aislamiento de datos entre procesos. |
| T08 | Monolito modular y trabajos persistentes en PostgreSQL | Ejecutor separado del mismo código si hay contención. Coste de sondeo y bloqueo a medir. Redis, microservicios e infraestructura externa aplazados y sujetos a justificación y aprobación. |
| T09 | Angular Standalone para frontend hermano | Evaluar otra solución y renderizado cliente, estático o servidor según SEO, hosting y experiencia. Acordar origen, autorización, fechas y generación de tipos antes de MP-17. |
| T10 | Sesión o JWT, controles de acceso y archivos privados | Resolver revocación, CSRF, CORS, retención y almacenamiento antes de MP-02/03. Proveedores externos sujetos a autorización. |

### Decisiones de producto

| N.º | Opciones por resolver | Sugerencia inicial |
|---|---|---|
| 1 | Productos — A WhatsApp, B carrito y pago en línea | A para lanzar rápido |
| 2 | Motos — A WhatsApp, B reserva en línea | A |
| 3 | Motos — A nuevas, B usadas, C ambas | C si el negocio vende ambas |
| 4 | Clientes — A invitados sin cuenta, B cuentas | A con acceso privado |
| 5 | Inventario — A disponible o agotado, B stock numérico | A si la venta es externa |
| 6 | Tickets — A incremental, B lote tradicional, C ambas | A si se entregan al aprobar |
| 7 | Validación — A manual, B manual y automática | A para el piloto y B como objetivo condicionado a evidencia fiable |
| 8 | PayCap y Telegram — A conservar, B descartar | Evaluar por separado, incluso si se elige A |
| 9 | Entrada QR presencial — A conservar, B descartar | B salvo control de asistencia |
| 10 | Campañas masivas — A conservar, B descartar | B inicialmente, mantener correo individual |
| 11 | Servicios publicitarios — A fijos, B administrables | B |
| 12 | Ganadores — A publicar resultado manual, B selección interna | A inicialmente |

La numeración 1–12 corresponde al maestro. La última columna es recomendación, no respuesta. Además quedan pendientes las siguientes decisiones.

- D13 — CMS, permisos de publicación, banners y promociones. Alternativa de contenido fijo.
- D14 — modalidades del sorteo, precio, moneda, zona, límites, reserva, liberación, devoluciones, pagos tardíos, condiciones, elegibilidad y privacidad. No presuponer sorteos por consumo.
- D15 — datos mínimos, verificación de invitados, retención, consulta privada y canal de entrega. Confirmar si se permiten correos y proveedor.
- D16 — permisos por rol, cuentas administrativas, recuperación, acceso a evidencia y exportación.
- D17 — alcance de analítica, consentimiento, métricas, umbrales, automatizaciones, responsables de revisión y cobertura operativa. OCR, IA y APIs externas requieren aprobación individual.
- D18 — ambientes, alojamiento, copias, restauración, presupuesto, monitorización y requisitos aplicables antes del lanzamiento.

Registrar futuras decisiones con ID, fecha, fuente de aprobación, alternativa descartada, motivo, consecuencias y fases afectadas. Ninguna opción adquiere estado Implementado o Verificado por figurar aquí.
