# BE-MP-18 · Preparación para producción

**Veredicto: no listo.** Que Railway aloje la API no la hace apta. Nada se desplegó ni se activó.

## Bloqueos

1. Almacenamiento privado: R2 sin aprobar; comprobantes y cargas responden 503.
2. Correo y SMS: adaptadores sin cuentas, dominio ni prueba real. SMS_OTP es obligatorio para V1 (D18).
3. Railway sin verificar: variables, comando previo, scheduler, worker, copia y ensayo de restauración ([guía](RAILWAY_DEPLOYMENT_GUIDE.md)).
4. Monitor externo sin desplegar.
5. Decisiones: tolerancia horaria, retención y reglas comerciales abiertas (D14 a D18).

## Procesos

| Proceso | Comando | Instancias |
|---|---|---|
| Migración (antes de arrancar) | `npm run start:migrate` | una vez |
| API | `node dist/server.js` | 1 (límites en memoria) |
| Scheduler | `node dist/modules/automation/cli.js scheduler` | 1 |
| Worker | `node dist/modules/automation/cli.js worker` | 1 o más |

El Dockerfile arranca solo la API; scheduler, worker y migración usan la misma imagen con otro comando. La imagen se construye y arranca en el trabajo `image` de CI. Primer administrador: `node dist/modules/identity/bootstrap.js` con el JSON por entrada estándar.

## Configuración

- `NODE_ENV=production`; secretos `JWT_SECRET` y `OTP_SECRET` distintos, 64 hexadecimales, desde un gestor.
- `DB_SSL=true` obligatorio si la base no es local ni de la red privada de Railway. La base no puede terminar en `_dev` o `_test`.
- `CORS_ORIGINS` y `PUBLIC_SITE_ORIGIN` con HTTPS. El frontend debe ser del mismo sitio que la API (cookies SameSite=Strict).
- En Railway, `CLIENT_IP_SOURCE=x-real-ip`; con otro proxy TLS, `TRUST_PROXY_HOPS=1`. Un valor mayor que el real permite falsear la IP.
- `RATE_LIMIT_MAX_REQUESTS`: el valor de ejemplo (100 cada 15 minutos por IP) es bajo para una SPA; dimensionar.
- El proxy termina TLS y limita tamaño de cuerpo y tiempos.

## Base de datos

Rol de aplicación sin superusuario. Recomendado: un rol para migrar y otro sin DDL para operar. 18 migraciones acumulativas; la reversión se bloquea si hay historial. Copias con `pg_dump -Fc` diarias y antes de migrar, cifradas y fuera del servidor; `scripts/backup-dev.mjs` es solo de desarrollo.

## Activación de proveedores

Todos deshabilitados. Ver [PROVIDER_SETUP_GUIDE](PROVIDER_SETUP_GUIDE.md).

## Repositorio (requiere autorización del propietario)

Proteger `main`: PR obligatorio, checks `check` e `image` del flujo Backend checks, rama actualizada, sin push directo ni forzado, solo squash.

## Lista antes de publicar

Bloqueos cerrados; CI verde; copia restaurada en un entorno aparte; migraciones aplicadas; secretos cargados; monitor apuntando a las rutas de salud; alerta de prueba recibida; sin datos de demostración; plan de reversión con la versión anterior y su copia.
