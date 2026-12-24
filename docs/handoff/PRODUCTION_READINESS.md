# BE-MP-17 · Preparación para producción

**Veredicto: no listo.** No se desplegó ni se contrató nada.

## Bloqueos

1. Almacenamiento privado de producción: no existe adaptador; comprobantes y cargas responden 503. Elegir proveedor e implementar `StorageProvider`.
2. Correo y SMS: no hay adaptadores reales ni se inyectan en `server.ts` y la CLI de automatización. SMS_OTP es obligatorio para V1 (D18).
3. Infraestructura: servidor, PostgreSQL, TLS, gestor de secretos, copias automáticas y ensayo de restauración.
4. Monitor externo configurado y probado.
5. Decisiones: anulación de movimientos, tolerancia horaria, retención de datos y reglas comerciales abiertas en DECISIONS (D14 a D18).

## Procesos

| Proceso | Comando | Instancias |
|---|---|---|
| Migración (antes de arrancar) | `npm run start:migrate` | una vez |
| API | `npm start` | 1 (límites en memoria) |
| Scheduler | `npm run start:scheduler` | 1 |
| Worker | `npm run start:worker` | 1 o más |

El Dockerfile arranca solo la API; scheduler, worker y migración usan la misma imagen con otro comando. La imagen no se construyó (no hay Docker en este equipo); sí se verificó una instalación `npm ci --omit=dev` con `dist`. Primer administrador: `node dist/modules/identity/bootstrap.js` con el JSON por entrada estándar.

## Configuración

- `NODE_ENV=production`; secretos `JWT_SECRET` y `OTP_SECRET` distintos, 64 hexadecimales, desde un gestor.
- `DB_SSL=true` obligatorio si la base no es local (certificado verificado). La base no puede terminar en `_dev` o `_test`.
- `CORS_ORIGINS` y `PUBLIC_SITE_ORIGIN` con HTTPS. El frontend debe ser del mismo sitio que la API (cookies SameSite=Strict).
- `TRUST_PROXY_HOPS=1` detrás de un proxy TLS; 0 sin proxy. Un valor mayor que el real permite falsear la IP.
- `RATE_LIMIT_MAX_REQUESTS`: el valor de ejemplo (100 cada 15 minutos por IP) es bajo para una SPA; dimensionar.
- El proxy termina TLS y limita tamaño de cuerpo y tiempos.

## Base de datos

Rol de aplicación sin superusuario. Recomendado: un rol para migrar y otro sin DDL para operar. 16 migraciones acumulativas; la reversión se bloquea si hay historial. Copias con `pg_dump -Fc` diarias y antes de migrar, cifradas y fuera del servidor; `scripts/backup-dev.mjs` es solo de desarrollo.

## Activación de proveedores (todos deshabilitados)

| Proveedor | Requisitos para activar |
|---|---|
| Correo | Proveedor y remitente aprobados, dominio con SPF/DKIM, adaptador, plantillas, prueba de entrega real |
| SMS OTP | Proveedor, presupuesto, regiones, `SMS_DAILY_LIMIT` mayor que 0, adaptador, prueba real |
| Telegram | Autorización, bot, chats, `TELEGRAM_ENABLED=true` y variables; reiniciar scheduler y worker |
| OCR | Tesseract 5 con idioma `spa`, `OCR_TESSERACT_PATH` absoluta, ejecutar `tests/integration/ocr-runtime.test.ts` |
| PayCap | Contrato escrito de Grupo GOLIN, adaptador, entorno de pruebas, autorización. Hoy cualquier valor distinto de `false` impide arrancar |
| Medios privados | Proveedor, cifrado, retención, adaptador, migración de archivos |

## Repositorio (requiere autorización del propietario)

Proteger `main`: PR obligatorio, check `check` del flujo Backend checks, rama actualizada, sin push directo ni forzado, solo squash.

## Lista antes de publicar

Bloqueos cerrados; CI verde; copia restaurada en un entorno aparte; migraciones aplicadas; secretos cargados; monitor apuntando a las rutas de salud; alerta de prueba recibida; sin datos de demostración; plan de reversión con la versión anterior y su copia.
