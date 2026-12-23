# Decisiones V2.2

APPROVED por el propietario en MP-01. El [alcance](PROJECT_SCOPE.md) resuelve las doce preguntas anteriores. Las decisiones de negocio y verificación multicanal son requisitos para fases posteriores. No autorizan implementación anticipada.

- T01–T07 APPROVED e IMPLEMENTED en la base. Node 24, npm y lockfile, ESM NodeNext, TypeScript strict, Express 5 REST /api/v1, PostgreSQL y Sequelize 6 con Umzug y tsx, Zod, OpenAPI estático, Pino, Helmet, cors, express-rate-limit, Vitest y Supertest. ESLint y Prettier para calidad. Versión exacta en package-lock.json. ESM unifica arranque y CLI. Umzug desacopla migraciones del arranque. El contrato estático requiere revisar cambios junto a las rutas.
- T08 APPROVED monolito modular y trabajos en PostgreSQL, motor en MP-14. T09 APPROVED Angular Standalone, Angular Material cuando aporte valor, diseño propio responsive, áreas pública y administrativa separadas, evaluar SSR o prerender por SEO.
- T10 PENDING mecanismo de sesión, revocación y CSRF. D13 APPROVED CMS. D14 condiciones comerciales, D15 titularidad y datos, D16 permisos concretos, D17 umbrales operativos y D18 infraestructura de lanzamiento continúan pendientes en sus detalles.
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
