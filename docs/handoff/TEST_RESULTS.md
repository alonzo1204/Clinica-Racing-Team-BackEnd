# MP-12 · Verificación local

PostgreSQL 18 temporal y datos sintéticos. Tres grupos específicos aprobados. Se verificaron separación de sesiones, vinculación, recuperación de invitado por tres canales, consumo único, revocación, expiración, consultas cruzadas y paginación. Probados derecho y emisión LEGACY, consumidores concurrentes, deduplicación y reenvío, permisos, auditoría, proveedor deshabilitado, fallos temporales y permanentes y recuperación de intento interrumpido.

Suite de 105 pruebas en 13 archivos aprobada. Typecheck, lint, formato con detección de fin de línea, build y referencias OpenAPI correctos. Once migraciones desde cero sin pendientes. Reversión vacía y reaplicación de MP-12 sobre MP-11 verificadas. Reversión bloqueada con historial. Sin proveedores reales ni escritura en la base permanente.
