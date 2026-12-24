# BE-MP-17 · Auditoría de seguridad

Alcance: revisión de código, pruebas locales y npm audit. Revisión adicional de arquitectura, finanzas y concurrencia con Opus (solo lectura). No hubo pentest ni pruebas contra un entorno desplegado. Responsable propuesto de los pendientes: **Prop.** propietario, **Back** desarrollo backend, **Infra** quien despliegue.

No se hallaron defectos críticos.

## Altos

| Hallazgo | Estado |
|---|---|
| Comprobante recargado tras rechazo quedaba bloqueado | Corregido y probado |
| Coincidencia horaria al milisegundo impedía aprobar pagos legítimos | Tolerancia manual configurable, 0 por defecto. Prop.: fijar el valor |
| Un movimiento mal digitado no puede anularse | Corregido en BE-MP-18 (anulación auditada aprobada) |
| La imagen de producción no podía migrar | Corregido |

## Medios

| Hallazgo | Mitigación | Resp. |
|---|---|---|
| Sin límite por cuenta | Corregido en BE-MP-18; con 20 fallos en 15 minutos, direcciones sin ingreso reciente esperan (recuperar la contraseña las libera) | Back |
| Cuentas reveladas por tiempo de respuesta | Corregido: se responde antes de enviar | Back |
| Límites de peticiones en memoria, por proceso | Una sola instancia de API o límite en el proxy | Infra |
| Historial modificable | Disparadores en 202612240006. El rol propietario de las tablas puede desactivarlos: separar rol de migración y de aplicación | Infra |
| Reintento antiguo de avisos no pasa por el registro de recuperación | Restringido a payment.reconcile y auditado | Back |
| uuid < 11.1.1 vía sequelize (2 entradas de npm audit) | Sequelize usa v1 y v4; el fallo afecta v3, v5 y v6 con buffer. Sin cambio incompatible | Back |
| Sin análisis antimalware de archivos | Se validan firma, formato y decodificación; los privados se sirven como adjunto | Prop. |
| main sin protección; MP-16 llegó sin PR | Ver PRODUCTION_READINESS | Prop. |

## Bajos

Segunda aprobación repetida abre un caso DUPLICATE; la confirmación no audita por separado compra, intento y movimiento (queda la fila de aprobación); medios de pago con destinos duplicados dejan avisos en revisión; SQL en algunos archivos de rutas. Resp. Back.

## Revisado sin cambios

Contraseñas Argon2id (sin debilitar); JWT de 5 minutos con algoritmo, emisor y audiencia fijos; refresh rotativo con detección de reutilización; OTP de 5 minutos con intentos y cuotas; RBAC por permiso y pertenencia de objetos cubiertos por pruebas; Origin y X-CRT-CSRF en escrituras; CORS con lista explícita; validación zod; SQL parametrizado, identificadores interpolados desde listas cerradas; sin SSRF (destinos salientes fijos); archivos privados con checksum y rechazo de enlaces simbólicos; registros sin cuerpo, URL ni cabeceras; errores sin detalle interno; webhook con HMAC y marca temporal (solo adaptador de prueba); adaptadores de prueba, demos y almacenamiento local rechazados en producción.

## BE-MP-18

Cerrados: liberación auditada de casos y reintento de interbloqueos. Abiertos nuevos: la versión anterior no arranca con las variables nuevas (reversión documentada); la IP de cliente depende de que Railway sobrescriba `X-Real-IP`; las barreras de entorno no alcanzan a herramientas como `psql`; la credencial de Railway viajó sin TLS desde la configuración local y conviene rotarla.
