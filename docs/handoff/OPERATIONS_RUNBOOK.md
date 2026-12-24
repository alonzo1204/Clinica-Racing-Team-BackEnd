# BE-MP-17 · Guía de operación

La recuperación de trabajos, envíos e incidentes está en el README, sección BE-MP-16. Aquí solo lo que la complementa.

## Contrato de monitoreo externo (sin configurar)

Un servicio externo al servidor consulta cada 60 s, sin credenciales, y avisa tras 3 fallos seguidos por un canal que no dependa del backend.

| Ruta bajo `/api/v1` | 200 | Fallo indica |
|---|---|---|
| `/health/live` | proceso HTTP vivo | API caída |
| `/health/ready` | PostgreSQL responde (2,5 s) | base o red |
| `/health/automation` | hay scheduler y worker con latido de menos de 60 s | caída de uno o ambos, aunque sea simultánea |

Las rutas de salud admiten 120 peticiones por minuto por IP. La respuesta de fallo es 503 sin detalle. Un despliegue sin automatización devolverá 503 en la tercera.

## Fallos y apagado

- Base caída: la API sigue viva, `/health/ready` da 503 y vuelve sola. Si scheduler o worker terminan, el supervisor del servidor debe reiniciarlos (política de reinicio siempre).
- Apagado: enviar SIGTERM. La API cierra en 10 s como máximo; scheduler y worker terminan el ciclo; los leases vencidos se reasignan.
- Arranque: una configuración inválida detiene el proceso nombrando las variables, sin valores.
- Registros JSON con `requestId` (cabecera X-Request-ID); en automatización el id del trabajo correlaciona. Enviar stdout a un recolector con rotación.

## Railway (BE-MP-18)

Despliegue en [RAILWAY_DEPLOYMENT_GUIDE](RAILWAY_DEPLOYMENT_GUIDE.md) y bases en [CLOUD_DATABASE_SAFETY](CLOUD_DATABASE_SAFETY.md). Un movimiento mal registrado y no consumido se anula desde la API (owner). Un caso bloqueado por un revisor desactivado se libera con `RELEASE`.

## Incidente

1. Identificar el alcance con las tres rutas y `/admin/operations/overview`.
2. Contener: detener scheduler y worker si hay efectos repetidos o datos dudosos. No editar tablas financieras a mano.
3. Ante sospecha de credenciales: rotar `JWT_SECRET` (invalida accesos vigentes), revocar sesiones y cambiar contraseñas; rotar `OTP_SECRET` invalida desafíos.
4. Recuperar con los endpoints auditados.
5. Registrar causa, tiempos y acciones sin datos personales.

## Copia y restauración

1. `pg_dump -Fc` y comprobar con `pg_restore --list`.
2. Restaurar en una base **nueva y aislada**: `pg_restore --no-owner --exit-on-error -d <base_nueva> <copia>`.
3. Comparar conteos y `SequelizeMeta`, migrar, y solo entonces cambiar el destino de la aplicación. Nunca restaurar encima de la base en uso.

Copiar también los archivos privados: la base guarda solo sus referencias.

## Retención (propuesta, pendiente de decisión)

Hoy nada se purga salvo procesos antiguos y medios fallidos. Proponer: sesiones y desafíos vencidos 90 días; trabajos y ejecuciones terminados 180 días; eventos de seguridad 1 año; pagos, aprobaciones, sorteos y auditoría según la obligación legal que indique el propietario; comprobantes, definir plazo tras el cierre del sorteo.
