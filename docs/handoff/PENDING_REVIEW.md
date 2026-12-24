# Revisión tras MP-14

- Aprobar frecuencias y límites (README) antes de operar. delivery.dispatch, ticket.legacy y media.integrity nacen deshabilitadas.
- Sin proveedores reales: ejecutar delivery.dispatch sin adaptador marca avisos como DISABLED (reintentables por administración).
- Límites del motor: bloqueos no SQL solo con cancelación cooperativa; negocio y cierre del trabajo no son atómicos (una caída puede registrar FAILED tras emitir; repetir LEGACY con el mismo batchId). Sin pruebas específicas de reinicio de proceso real.
- Incidencias sin endpoint de reconocimiento o resolución: corresponde a MP-16.
- Catálogo: revisar fuentes SPEC_PARTIAL, URLs MY2025 de Yamaha EU, medidas K&N KN-164, referencias DID. Sin imágenes ni licencias. Disponibilidad OUT_OF_STOCK significa "por confirmar".
- Siguen vigentes los pendientes de MP-02 a MP-13 (proveedores, almacenamiento productivo, retención, lanzamiento). Sin despliegue ni inicio de MP-15.

- Proteger main en GitHub (exigir PR y CI) para impedir pushes directos.
