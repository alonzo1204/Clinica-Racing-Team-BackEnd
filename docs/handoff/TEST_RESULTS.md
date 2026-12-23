# MP-08 · Verificación

- PostgreSQL 18 aislado y datos sintéticos. Pasaron cuatro grupos específicos tras corregir la sintaxis de las protecciones SQL. Suite consolidada con 89 pruebas aprobadas en 12 archivos.
- Reloj controlado sin esperas. Se verificaron límites de apertura y cierre, retraso de persistencia, pausa, reanudación, concurrencia, idempotencia, RBAC, rollback de auditoría, restricciones y protección de archivos y bases publicadas.
- Typecheck, lint, formato con detección de saltos de línea de Windows y build correctos. Umzug aplicó siete migraciones, revirtió MP-08 en vacío y la reaplicó sobre MP-07 sin pendientes. Reversión con historial bloqueada.
- 167 operaciones en OpenAPI y referencias internas comprobadas. Consultar GitHub Actions para la CI de la rama, PR y main.
