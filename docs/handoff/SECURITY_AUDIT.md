# BE-MP-17 · Auditoría de seguridad

Alcance: revisión de código, pruebas locales y npm audit. Revisión adicional de arquitectura, finanzas y concurrencia con Opus (solo lectura). No hubo pentest ni pruebas contra un entorno desplegado. Responsable propuesto de los pendientes: **Prop.** propietario, **Back** desarrollo backend, **Infra** quien despliegue.

No se hallaron defectos críticos.

## Altos

| Hallazgo | Estado |
|---|---|
| Comprobante recargado tras rechazo quedaba bloqueado | Corregido y probado |
| Coincidencia horaria al milisegundo impedía aprobar pagos legítimos | Tolerancia manual configurable, 0 por defecto. Prop.: fijar el valor |
| Un movimiento mal digitado no puede anularse y vuelve ambiguo al correcto | **Abierto**. MP-11 prohíbe la anulación. Prop.: decidir; Back: implementar anulación auditada de movimientos no consumidos. Mitigación: verificar contra el estado de cuenta antes de registrar |
| La imagen de producción no podía migrar | Corregido |

## Medios

| Hallazgo | Mitigación | Resp. |
|---|---|---|
| Sin bloqueo por cuenta ante intentos de login; solo límite por IP | Argon2id 64 MiB y límite HTTP; añadir contador por cuenta | Back |
| Registro y olvido de clientes podrían revelar cuentas por tiempo de respuesta cuando haya proveedor | Responder antes de enviar, como hace el flujo administrativo | Back |
| Límites de peticiones en memoria, por proceso | Una sola instancia de API o límite en el proxy | Infra |
| Aprobaciones, movimientos y auditoría no tienen protección de UPDATE/DELETE en la base | Rol de aplicación sin DDL; triggers aditivos | Back, Infra |
| Reintento antiguo de avisos no pasa por el registro de recuperación | Restringido a payment.reconcile y auditado | Back |
| uuid < 11.1.1 vía sequelize (2 entradas de npm audit) | Sequelize usa v1 y v4; el fallo afecta v3, v5 y v6 con buffer. Sin cambio incompatible | Back |
| Sin análisis antimalware de archivos | Se validan firma, formato y decodificación; los privados se sirven como adjunto | Prop. |
| main sin protección; MP-16 llegó sin PR | Ver PRODUCTION_READINESS | Prop. |

## Bajos

Segunda aprobación repetida abre un caso DUPLICATE; la confirmación no audita por separado compra, intento y movimiento (queda la fila de aprobación); un caso reclamado por un administrador desactivado solo lo libera el propietario por base; posible interbloqueo entre canje de acceso y reclamo de titularidad (un 500 reintentable); medios de pago con destinos duplicados dejan avisos en revisión; SQL en algunos archivos de rutas. Resp. Back.

## Revisado sin cambios

Contraseñas Argon2id (sin debilitar); JWT de 5 minutos con algoritmo, emisor y audiencia fijos; refresh rotativo con detección de reutilización; OTP de 5 minutos con intentos y cuotas; RBAC por permiso y pertenencia de objetos cubiertos por pruebas; Origin y X-CRT-CSRF en escrituras; CORS con lista explícita; validación zod; SQL parametrizado, identificadores interpolados desde listas cerradas; sin SSRF (destinos salientes fijos); archivos privados con checksum y rechazo de enlaces simbólicos; registros sin cuerpo, URL ni cabeceras; errores sin detalle interno; webhook con HMAC y marca temporal (solo adaptador de prueba); adaptadores de prueba, demos y almacenamiento local rechazados en producción.
