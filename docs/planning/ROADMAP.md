# Roadmap oficial V2.2

Las dependencias son técnicas. No implican autorización de inicio. Los números de fase se expresan sin prefijo en la columna de dependencias. Los códigos T y D remiten a [DECISIONS](DECISIONS.md). Cada fase requiere alcance aceptado y evidencia de los criterios aplicables. Omitir opciones descartadas y documentar su impacto. BE-MP-18 es el último alcance autorizado. Identidad probada localmente. Proveedores pendientes.

| MP | Fase | Depende de | Criterio de aceptación futuro o documental | Decisión bloqueante |
|---|---|---|---|---|
| MP-00 | Architecture & Project Planning | — | Alcance, reglas, decisiones, arquitectura y cuatro informes enlazados. IDs preservados. | Cerrada por encargo MP-01. |
| MP-01 | Backend Foundation & Database Infrastructure | 00 | Arranque validado, estado de disponibilidad, errores uniformes, conexión y migración de prueba aislada, pruebas de base repetibles. | Verificar entorno y alcance V2.2. |
| MP-02 | Authentication, Administrators, RBAC & Multi-Channel Verification | 01 | Acceso denegado por defecto, sesión revocable y pruebas positivas y negativas por acción. | T10 resuelta, matriz inicial implementada. Presupuesto y proveedores para entrega real pendientes. |
| MP-03 | Business Settings, Audit & Media | 02 | Configuración pública filtrada, cambios auditables, evidencia privada inaccesible al público. | Verificado localmente. Proveedor y retención pendientes antes de producción. |
| MP-04 | Workshop CMS, Services, Banners & Gallery | 03 | Solo contenido vigente visible, sin registro operativo. | Verificado localmente. Contenido y dominios externos por aprobar. |
| MP-05 | Product Catalog, Brands & Categories | 03 | Publicar y archivar, verificar visibilidad en detalle y listado, filtros y modalidad de contacto elegida. | Implementado. Propuestas de jerarquía, atributos y compatibilidad pendientes de aprobación. |
| MP-06 | Motorcycle Catalog & Specifications | 03 y marcas de 05 si se comparten | Ficha por unidad, galería y estado coherente en todas las vistas. | Implementado con fichas versionadas. Revisar propuestas MP-06 en DECISIONS. |
| MP-07 | Search, Promotions, Featured & Analytics | 05,06 y 04 si usa banners | Opciones autorizadas filtran ocultos, respetan vigencias y separan clics de ventas. | Implementado INT03, INT04, INT06, INT07, INT08, INT10, INT11 e INT24. Revisar D17, condiciones y retención. |
| MP-08 | Raffle Events, Prizes & Lifecycle | 03 | Evento con bases y premios, fechas y cupos validados en servidor, cierre impide nuevas compras. | Base implementada con INT12. D14, cupos reales, numeración y adjudicación pendientes. |
| MP-09 | Customers, Participants, Purchases & Payment Methods | 08,02,03 | Total recalculado, intentos completos y compra idempotente, sin abonos. | Implementado localmente. D14–D17 y proveedores pendientes de lanzamiento. |
| MP-10 | Ticket Generation Engine | 08,09 | Último cupo y solicitudes simultáneas probados en PostgreSQL real aislado sin duplicar ni exceder límites. | Motor probado localmente. LEGACY comercial pendiente de MP-11/13. |
| MP-11 | Payment Validation & Reconciliation | 09,10 | Aprobación atómica, movimiento irrepetible, rechazo trazable y salida durable sin envío dentro de la transacción. | Implementado y probado localmente. Pendientes política de tardíos y fuente real MP-15. |
| MP-12 | Private Ticket Access & Notifications | 11 | Aislamiento de compradores, acceso temporal o autenticado y reenvío sin nueva emisión. | Implementado y probado localmente. D15 y canales reales pendientes. |
| MP-13 | Event Closing, Winners & Reports | 08,10,11 | Cierre reproducible, elegibles congelados, ganador asociado al evento e informe sin doble contabilización. | Implementado con restricciones para múltiples premios y correspondencia externa. |
| MP-14 | Persistent Automation Engine | 01,03,11,12 | Recuperar tareas tras interrupción, acotar reintentos, impedir finalización por intento vencido. | Implementado y probado localmente. Política de reintentos propuesta; D17 pendiente. |
| MP-15 | PayCap, OCR & Automated Reconciliation | 11,14 | Validar avisos antes y después, duplicados, ilegibles y ambiguos. Revisión humana de dudas. | Implementado con PayCap en STANDBY y sin proveedor real; OCR real sin evaluar. |
| BE-MP-16 | Operational Control, Monitoring & Recovery (antes MP-16) | 13,14 y 15 | Incidentes accionables, métricas conciliadas y recuperación auditada sin efectos repetidos. | Telegram real requiere autorización y credenciales. |
| BE-MP-17 | Backend Final Audit, Integration, Security, Performance & Production Readiness (parte backend del antiguo MP-21) | 01–16 aplicables | Evidencia de integración, concurrencia, permisos, restauración, rendimiento y reversión. Sin permiso de despliegue. Auditado; no listo para producción (ver handoff). | D18 y validación real de SMS_OTP antes de V1. |
| BE-MP-18 | Railway Cloud Readiness & Provider Integration | 17 | Barreras de entorno, despliegue Railway documentado, adaptadores Resend y Twilio simulados, OCR real en la imagen y anulación auditada. Sin despliegue ni activación. | Fusión y migración en Railway requieren autorización. R2 pendiente. |

Los catálogos y sorteos comparten la base de MP-03 pero son independientes entre sí. La auditoría de seguridad se prevé desde MP-02 y se consolida en MP-03. MP-11 debe persistir la intención de entrega y MP-12 resolver el reenvío mínimo antes de generalizar el motor en MP-14. PayCap y Telegram están aprobados para sus fases. La seguridad y las pruebas acompañan cada fase. MP-21 reúne evidencias, sin otorgar permiso de despliegue.

### 19.1. Distribución de verificación multicanal

MP-02:

- Núcleo de autenticación.
- Administradores.
- Roles y permisos.
- Sesiones.
- Motor de verificación.
- OTP.
- Adaptadores de correo y SMS.
- Políticas de seguridad.
- Integración de proveedor cuando esté aprobado.

MP-09:

- Clientes registrados.
- Clientes invitados.
- Verificación de correo y teléfono.
- Recuperación de cuentas.
- Vinculación segura de identidad comercial.

MP-12:

- Acceso privado a tickets.
- Verificación de invitados.
- Notificaciones transaccionales.
- Entrega de participaciones.

MP-16:

- Monitoreo de proveedores.
- Errores de entrega.
- Consumo.
- Presupuesto.
- Alertas.
- Recuperación.

MP-19:

- Interfaces de verificación.
- OTP por correo.
- OTP por SMS.
- Recuperación de cuentas.
- Registro de clientes.
- Experiencia de invitados.

MP-20:

- Administración de canales.
- Configuración de políticas dentro de límites seguros.
- Monitoreo administrativo.

MP-21:

- Pruebas integrales.
- Seguridad.
- Abuso.
- Disponibilidad.
- Entrega real mediante proveedores aprobados.

La verificación mediante SMS deberá estar operativa antes del lanzamiento de V1.

## Secuencias independientes (2026-12-24)

Decisión del propietario: backend y frontend tienen secuencias de macroprompts separadas. Los identificadores MP-00 a MP-16 siguen válidos como referencia histórica. Las fases del frontend pertenecen a su propio repositorio y se numeran FE-MP; su numeración y alcance se definen allí. Las menciones anteriores a MP-19, MP-20 y MP-21 en este documento se conservan como historia.

Fases retiradas del roadmap activo del backend (no autorizan implementación):

| MP | Fase | Depende de | Criterio de aceptación futuro o documental | Decisión bloqueante |
|---|---|---|---|---|
| MP-17 (histórico) | Angular Foundation & Design System | 01 y contrato de 02 | En repositorio hermano, navegación básica accesible, cliente de API tipado y estados de error. | T09, SEO y autorización en el frontend. |
| MP-18 (histórico) | Public Website & Commercial Catalogs | 17,05,06 y 04/07 | Taller informativo, catálogos móviles, enlaces compartibles y consultas correctas sin publicar ocultos. | Contenido final y contacto comercial. |
| MP-19 (histórico) | Raffle Purchase UX & Identity Verification | 17,08–13 | Recorrido completo hasta consulta privada, con pendientes, rechazo y reintento sin duplicación. | D14, D15 y experiencia OTP. |
| MP-20 (histórico) | Administrative Frontend | 17,02,03 y módulos aprobados hasta 16 | Menús y acciones por permiso, gestión de publicaciones y revisión de excepciones, autorización real en API. | D16, D17, políticas mínimas. |
| MP-21 (histórico) | Integration, Security, Performance & Production Readiness | 01–20 aplicables | Evidencia de integración, concurrencia, permisos, restauración, rendimiento y reversión. Revisión de pendientes antes de liberar. | D18 y validación real de SMS_OTP antes de V1. |
