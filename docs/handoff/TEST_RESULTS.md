# MP-09 · Verificación local

- PostgreSQL 18 temporal y datos sintéticos. Cinco grupos específicos aprobados. La cuota SMS de pruebas se configuró solo en el doble aislado. No hubo entregas reales.
- Se verificaron registro, activación, audiencias, rotación y replay, recuperación, cambios de correo y contraseña, SMS, permisos, acceso de invitados y vinculación explícita. Concurrencia real sobre último cupo, cierre durante bloqueo, reintentos, importes, expiración, evidencia protegida, revisión, corrección, acceso cruzado y rollback.
- Suite consolidada con 94 pruebas aprobadas en 13 archivos. Typecheck, lint, formato con detección de fin de línea y compilación correctos. Ocho migraciones desde cero, reversión de MP-09 en vacío y reaplicación sobre MP-08 sin pendientes. Reversión bloqueada con datos.
- 210 operaciones OpenAPI con referencias locales resueltas. CI remota consultable en GitHub Actions.
