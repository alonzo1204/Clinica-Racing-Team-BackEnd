# BE-MP-18 · Seguridad de las bases de datos

## Tres entornos

| Entorno | Identidad | Quién escribe |
|---|---|---|
| Desarrollo permanente | `127.0.0.1`, base `clinica_racing_team_dev`, rol `crt_dev` | el propietario |
| Pruebas desechable | `127.0.0.1:55432`, `clinica_racing_team_test`, `crt_test` | solo las pruebas |
| Railway | host `*.railway.internal` o proxy de Railway | solo los servicios desplegados |

## Acción pendiente en tu equipo

El archivo `.env` local apunta a la PostgreSQL de Railway con `NODE_ENV=development`. Desde BE-MP-18 la aplicación y la CLI se niegan a usar esa combinación. Recomendado: restaurar en `.env` la configuración local (la de `.env.local`) y, como la contraseña de Railway estuvo viajando sin TLS por el proxy público, **rotarla**.

## Barreras

- Las pruebas exigen la identidad exacta de la base desechable; una `DATABASE_URL` heredada provoca un conflicto y detiene todo.
- `development` exige host local. Decide el host, no el nombre del entorno.
- `undo` y `seed` solo en local y nunca dentro de Railway.
- `migrate` hacia una base remota solo dentro de Railway o con `ALLOW_REMOTE_DATABASE=true` escrita en el entorno de esa ejecución; la línea en `.env` no basta.
- Desde el 2026-12-24, por decisión del propietario, el desarrollo usa la base del servidor: `.env` con `ALLOW_REMOTE_DATABASE=true`. La base local se usa con `npm run start:local`, `dev:local` y `db:migrate:local` (`.env.local`). Las pruebas siguen solo en la base aislada.
- Los datos de demostración siguen limitados a la base de desarrollo exacta.
- No existe comando de restauración. `scripts/backup-dev.mjs` rechaza cualquier base que no sea la de desarrollo.

Límite: estas barreras están en la aplicación. `psql`, `pg_restore` o una herramienta gráfica con las credenciales de Railway no pasan por ellas.

## Copia y restauración comprobada de Railway

1. Con el acceso público activado temporalmente, desde un equipo de confianza y con la conexión en una variable de entorno (no en el historial): `pg_dump -Fc "$RAILWAY_URL" -f crt-railway.dump`, usando `PGSSLMODE=require`.
2. Comprobar: `pg_restore --list crt-railway.dump`.
3. Ensayar la restauración en una base local **nueva y vacía**, nunca en `clinica_racing_team_dev` ni en Railway, y contar filas de `purchases`, `payment_movements` y `"SequelizeMeta"`.
4. Guardar el volcado cifrado fuera del repositorio y borrarlo según la retención acordada. Desactivar el acceso público.

Si tu plan de Railway ofrece copias del volumen, activarlas además; no se verificó su disponibilidad.

## Historial protegido

La migración `202612240006` rechaza modificar o borrar auditoría, eventos de seguridad, aprobaciones, decisiones y anulaciones; impide borrar movimientos, casos y eventos de dominio; y hace finales los movimientos consumidos o anulados. Protege contra errores de la aplicación, no contra quien tenga el rol propietario de las tablas, que puede desactivar los disparadores. Una futura purga por retención necesitará una migración aprobada.
