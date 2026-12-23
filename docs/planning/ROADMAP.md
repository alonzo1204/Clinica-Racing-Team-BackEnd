# Roadmap propuesto

Las dependencias son técnicas. No implican autorización de inicio. Los números de fase se expresan sin prefijo en la columna de dependencias. Los códigos T, D y números de producto remiten a [DECISIONS](DECISIONS.md). Cada fase requiere alcance aceptado y evidencia de los criterios aplicables. Omitir opciones descartadas y documentar su impacto. MP-00 es la única fase trabajada.

| MP | Fase | Depende de | Criterio de aceptación futuro o documental | Decisión bloqueante |
|---|---|---|---|---|
| MP-00 | Architecture & Project Governance | — | Alcance, reglas, decisiones, arquitectura y cuatro informes enlazados. IDs preservados. | Revisión del usuario para cerrar y autorizar MP-01. |
| MP-01 | Backend Foundation & Database Infrastructure | 00 | Arranque validado, estado de disponibilidad, errores uniformes, conexión y migración de prueba aislada, pruebas de base repetibles. | T01–T08 en lo aplicable a la base, autorización de paquetes y PostgreSQL aislado. |
| MP-02 | Authentication, Administrators & RBAC | 01 | Acceso denegado por defecto, sesión revocable y pruebas positivas y negativas por acción. | T10, D16, alta inicial y recuperación. |
| MP-03 | Business Settings, Audit & Media Management | 02 | Configuración pública filtrada, cambios auditables, evidencia privada inaccesible al público. | T10, D15, política de almacenamiento y auditoría. |
| MP-04 | Public Content, Services, Banners & Gallery | 03 | Si se aprueba CMS, solo contenido vigente visible y ningún registro operativo. Si se descarta, documentar alternativa fija. | D13 y aprobación CMS. |
| MP-05 | Product Catalog | 03 | Publicar y archivar, verificar visibilidad en detalle y listado, filtros y modalidad de contacto elegida. | 1, 5 y atributos, variantes y stock. |
| MP-06 | Motorcycle Catalog | 03 y marcas de 05 si se comparten | Ficha por unidad, galería y estado coherente en todas las vistas. | 2, 3 y política de reserva. |
| MP-07 | Search, Promotions & Commercial Analytics | 05,06 y 04 si usa banners | Opciones autorizadas filtran ocultos, respetan vigencias y separan clics de ventas. | D13, D17 y aprobación de cada opción. |
| MP-08 | Raffle Events, Prizes & Lifecycle | 03 | Evento con bases y premios, fechas y cupos validados en servidor, cierre impide nuevas compras. | D14, modalidades y reglas de cierre. |
| MP-09 | Participants, Purchases & Payment Methods | 08,02,03 | Total recalculado, intentos completos y compra idempotente, sin abonos. | 4, 7, D14, D15 y medios de pago. |
| MP-10 | Ticket Engine, Number Allocation & Concurrency | 08,09 | Último cupo y solicitudes simultáneas probados en PostgreSQL real aislado sin duplicar ni exceder límites. | 6, D14, numeración, reserva y selección manual. |
| MP-11 | Payment Validation & Reconciliation | 09,10 | Aprobación atómica, movimiento irrepetible, rechazo trazable y salida durable sin envío dentro de la transacción. | 7, autoridad para aprobar y tratar importes incorrectos. |
| MP-12 | Private Ticket Access & Notifications | 11 | Aislamiento de compradores, acceso temporal o autenticado y reenvío sin nueva emisión. | 4, 9, 10, D15. Canales opcionales aprobados. |
| MP-13 | Event Closing, Winners & Reports | 08,10,11 | Cierre reproducible, elegibles congelados, ganador asociado al evento e informe sin doble contabilización. | 12, D14 y datos publicables. |
| MP-14 | Persistent Automation Engine | 01,03,11,12 | Recuperar tareas tras interrupción, acotar reintentos, impedir finalización por intento vencido. | T08, D17, límites y revisión de fallos. |
| MP-15 | PayCap, OCR & Automated Reconciliation | 11,14 | Solo si se autoriza, validar avisos antes y después, duplicados, ilegibles y ambiguos. Revisión humana de dudas. | 7, 8, D15, D17, contrato y pruebas aisladas del proveedor. |
| MP-16 | Operational Dashboard, Alerts & Recovery | 13,14 y 15 si se habilita | Mostrar incidentes accionables, métricas conciliadas y recuperación auditada sin efectos repetidos. | D16, D17, canales y umbrales autorizados. |
| MP-17 | Angular Foundation & Design System | 01 y contrato de 02 | En repositorio hermano, navegación básica accesible, cliente de API tipado y estados de error. | T09, identidad visual, autorización para trabajar en frontend. |
| MP-18 | Public Website & Commercial Catalogs | 17,05,06 y 04/07 según alcance | Taller informativo, catálogos móviles, enlaces compartibles y consultas correctas sin publicar ocultos. | 1–3, D13, contenidos y SEO. |
| MP-19 | Raffle Purchase Experience | 17,08–13 | Recorrido completo hasta consulta privada, con pendientes, rechazo y reintento sin duplicación. | 4, 6, 7, D14, D15 y bases visibles. |
| MP-20 | Administrative Frontend | 17,02,03 y módulos aprobados hasta 16 | Menús y acciones por permiso, gestión de publicaciones y revisión de excepciones, autorización real en API. | D16, D17 y módulos habilitados. |
| MP-21 | Integration, Security & Production Readiness | 01–20 aplicables | Evidencia de integración, concurrencia, permisos, restauración, rendimiento y reversión. Revisión de pendientes antes de liberar. | D18, aceptación del negocio y autorización separada de despliegue. |

Los catálogos y sorteos comparten la base de MP-03 pero son independientes entre sí. La auditoría de seguridad se prevé desde MP-02 y se consolida en MP-03. MP-11 debe persistir la intención de entrega y MP-12 resolver el reenvío mínimo antes de generalizar el motor en MP-14. MP-15 puede omitirse manteniendo validación manual. La seguridad y las pruebas acompañan cada fase. MP-21 reúne evidencias, sin otorgar permiso de despliegue.
