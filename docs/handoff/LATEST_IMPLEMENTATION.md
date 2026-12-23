# MP-01 · Última implementación

- package.json y lockfile fijan dependencias reproducibles. Node 24 ESM y TypeScript NodeNext strict. tsconfig.build.json deja pruebas fuera de dist.
- src/config y src/database centralizan entorno, conexiones y CLI. Umzug y tsx permiten migraciones TS explícitas fuera de npm start. Sin sincronización de dominio.
- src/app.ts separado de server.ts permite probar HTTP sin abrir un servidor persistente. Observación segura, Helmet, cors, límites por IP, Zod, errores normalizados y sonda inyectable en modules/health.
- openapi.json, README.md, Dockerfile, compose.yaml, workflow CI y tests. Docker opcional. PostgreSQL aislado para integración.
- AGENTS y docs actualizados según MP-01 V2.2. Maestro histórico conservado. SMS_OTP obligatorio y arquitectura de identidad documentada, sin código OTP. Sin frontend ni cambios en JL System. Sin commit o push.
