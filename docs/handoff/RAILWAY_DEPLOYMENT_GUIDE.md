# BE-MP-18 · Despliegue en Railway

Nada de esto se ha aplicado ni verificado contra tu proyecto de Railway: no hubo acceso. Railway despliega `main` automáticamente, así que **fusionar es desplegar**.

## Antes de fusionar (obligatorio)

Si se fusiona sin estos pasos, la API puede no arrancar o arrancar sin las tablas nuevas y rechazar todos los inicios de sesión.

1. Hacer y comprobar una copia de la base ([CLOUD_DATABASE_SAFETY](CLOUD_DATABASE_SAFETY.md)).
2. En la consola de datos de PostgreSQL: `SELECT name FROM "SequelizeMeta" ORDER BY name;` (si la tabla no existe, la base está sin migrar). Puede contener migraciones aplicadas desde un equipo local, porque `.env` apuntaba a Railway.
3. Revisar las variables del servicio de API (tabla siguiente). Ya no arranca con `NODE_ENV=development` y una base remota, ni con `DB_SSL=false` hacia el proxy público.
4. Poner el **comando previo** `npm run start:migrate` y el **healthcheck** `/api/v1/health/ready`. Con healthcheck, un despliegue que no queda listo no sustituye al anterior.
5. Activar **Wait for CI**.

## Servicios

Los tres usan este repositorio, rama `main`, y el `Dockerfile`. Configurarlos en el panel: Railway declara obsoleto su "Config as Code", por eso no hay `railway.json`.

| Ajuste | API | Scheduler | Worker |
|---|---|---|---|
| Comando de inicio | `node dist/server.js` | `node dist/modules/automation/cli.js scheduler` | `node dist/modules/automation/cli.js worker` |
| Comando previo | `npm run start:migrate` | ninguno | ninguno |
| Dominio público | sí | no | no |
| Healthcheck (300 s) | `/api/v1/health/ready` | ninguno | ninguno |
| Réplicas iniciales | 1 (límites HTTP en memoria) | 1 | 1 |
| Reinicio | On failure | On failure | On failure |
| Drenaje (`RAILWAY_DEPLOYMENT_DRAINING_SECONDS`) | 20 | 20 | 20 |
| `DB_POOL_MAX` | 10 | 3 | 5 |

Usar `node` directamente como comando de inicio. Con `npm start`, npm y el shell reciben `SIGTERM` y el proceso no cierra ordenadamente (comprobado en la CI de la imagen).

Scheduler y worker esperan hasta 10 minutos a que las migraciones terminen. No crean trabajos duplicados durante un solapamiento: la base lo impide.

## Variables

Sin valores aquí. Usar el gestor de variables de Railway.

| Grupo | Variables |
|---|---|
| Comunes obligatorias | `NODE_ENV=production`, `APP_NAME`, `APP_VERSION`, `APP_TIMEZONE`, `APP_CURRENCY`, `HOST=0.0.0.0`, `API_PREFIX`, `LOG_LEVEL`, `CORS_ORIGINS` (HTTPS), `HTTP_BODY_LIMIT`, `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX_REQUESTS`, `JWT_SECRET`, `OTP_SECRET` (distintos, 64 hex), `SMS_DAILY_LIMIT`, `PORT` (Railway la inyecta en la API; en scheduler y worker poner cualquier valor válido) |
| Base | `DATABASE_URL=${{Postgres.DATABASE_URL}}` (red privada), `DB_SSL=false`. **Borrar** `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` o dejarlas idénticas: si difieren, no arranca |
| Proxy | `CLIENT_IP_SOURCE=x-real-ip` (**obligatoria**: la API no arranca en Railway sin ella), `TRUST_PROXY_HOPS=0` |
| Sitio | `PUBLIC_SITE_ORIGIN` |
| Proveedores | ver [PROVIDER_SETUP_GUIDE](PROVIDER_SETUP_GUIDE.md); todo deshabilitado por defecto |

Los tres servicios necesitan las mismas variables de base y secretos.

`DB_SSL=false` solo se admite hacia `*.railway.internal` (red cifrada con WireGuard) o local. El proxy público exige TLS con certificado verificado; la imagen de PostgreSQL de Railway puede no superar esa verificación y no debe desactivarse: usar la red privada.

## Conexiones

10 + 3 + 5 = 18, hasta 36 durante un solapamiento, más 3 de la migración. Comprobar con `SHOW max_connections;` que quede margen para administración.

## Migraciones

- Único responsable: el comando previo de la API. Un segundo migrador simultáneo falla; un hueco en el historial detiene la migración.
- Si el comando previo falla, Railway no despliega.
- Las migraciones `202612240005` y `202612240006` son aditivas; la versión anterior sigue funcionando sobre ellas.
- `undo` y `seed` se rechazan fuera de una base local.
- Ejecutar cualquier proceso desde fuera de Railway contra una base remota exige `ALLOW_REMOTE_DATABASE=true`.

## Reversión

1. Redesplegar la versión anterior en los tres servicios. No revertir migraciones. **La configuración no es retrocompatible**: la versión anterior no entiende `DATABASE_URL` ni admite `DB_SSL=false` hacia `*.railway.internal`. Anotar antes las variables actuales y restaurarlas al volver atrás.
2. La versión anterior no excluye movimientos anulados de la detección de ambigüedad: si ya hubo anulaciones, revisar esos casos a mano. La base impide aprobar un movimiento anulado.
3. Restaurar datos solo como último recurso, en una base nueva, y cambiar la referencia de `DATABASE_URL`. Nunca sobre la base en uso.

## Recursos

Ver la memoria medida por el trabajo `image` de CI en [TEST_RESULTS](TEST_RESULTS.md). Son procesos en reposo, sin carga: no sirven para dimensionar tráfico. El OCR es el consumo variable del worker (un reconocimiento a la vez, un hilo, imagen limitada a 2000×4000).
