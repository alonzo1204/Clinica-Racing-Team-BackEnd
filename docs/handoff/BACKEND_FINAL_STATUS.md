# BE-MP-18 · Estado final del backend

[Producción](PRODUCTION_READINESS.md) · [Seguridad](SECURITY_AUDIT.md) · [Rendimiento](PERFORMANCE_BASELINE.md) · [Operación](OPERATIONS_RUNBOOK.md) · [Integración frontend](FRONTEND_INTEGRATION_GUIDE.md)

| Veredicto | Resultado |
|---|---|
| Implementación del backend completa | **NO**: falta el adaptador de almacenamiento de producción (R2 sin aprobar) |
| Listo para integrar el frontend | **SÍ**, contra desarrollo y con los límites indicados en la guía |
| Listo para desplegar en producción | **NO** |

## Capacidades

COMPLETE: implementada y probada localmente. COMPLETE_WITH_CONFIGURATION: código completo, necesita configuración. STANDBY: detenida por decisión. PARTIAL: falta parte. BLOCKED: no puede funcionar en producción.

| Capacidad | Estado | Nota |
|---|---|---|
| Autenticación y autorización | COMPLETE | |
| Roles y permisos | COMPLETE | Matriz cerrada owner, auditor, operator |
| Cuentas de clientes | COMPLETE_WITH_CONFIGURATION | Resend sin configurar |
| Verificación de correo y SMS OTP | COMPLETE_WITH_CONFIGURATION | Resend y Twilio probados solo con simulación |
| Catálogos de motocicletas y productos | COMPLETE_WITH_CONFIGURATION | Imágenes requieren almacenamiento de producción |
| Gestión de servicios y CMS | COMPLETE_WITH_CONFIGURATION | Igual que catálogos |
| Flujo comercial por WhatsApp | COMPLETE_WITH_CONFIGURATION | Enlaces wa.me; definir número en ajustes. Sin API de WhatsApp |
| Ciclo de vida de sorteos | COMPLETE | D14 y reglas comerciales pendientes |
| Compra y reserva | COMPLETE | Invitado sin proveedores; cliente registrado requiere correo |
| Evidencia de pago | BLOCKED | Sin almacenamiento privado de producción responde 503 |
| Aprobación manual | COMPLETE | Con anulación auditada |
| Conciliación independiente de proveedor | COMPLETE | Aprobación automática solo en pruebas aisladas |
| PayCap | STANDBY | Sin contrato verificable |
| OCR | COMPLETE_WITH_CONFIGURATION | Incluido en la imagen; desactivado |
| Generación de tickets | COMPLETE | |
| Selección de ganadores | COMPLETE | Correspondencia externa (EXTERNAL_RESULT) pendiente |
| Notificaciones | COMPLETE_WITH_CONFIGURATION | Deshabilitadas |
| Automatización persistente | COMPLETE | |
| Incidentes y recuperación | COMPLETE | |
| Monitoreo operativo | PARTIAL | Uptime Kuma sin desplegar |
| Telegram | COMPLETE_WITH_CONFIGURATION | Deshabilitado; sin mensajes reales |
| APIs administrativas | COMPLETE | |

## Corregido en BE-MP-17

- Recarga del mismo comprobante tras un rechazo de la misma compra: ya no queda AMBIGUOUS.
- Tolerancia horaria configurable para revisión manual (0 por defecto).
- Misma referencia, importe, moneda y hora en dos movimientos: AMBIGUOUS.
- Identificador externo único por proveedor o canal (migración 202612240004).
- Avisos de proveedores sin fuente aprobada se rechazan.
- La auditoría de integridad detecta compras confirmadas sin aprobación o tickets.
- La imagen compilada puede migrar y conserva umzug en dependencias de producción.
- TRUST_PROXY_HOPS, TLS obligatorio hacia base remota, límite propio de salud y GET /health/automation.
- Índice del historial de trabajos y override de semver vulnerable.
