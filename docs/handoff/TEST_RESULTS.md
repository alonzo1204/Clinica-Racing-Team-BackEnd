# Evidencia MP-04

- La ejecución de GitHub Actions 51390066824 del commit base de MP-03 concluyó satisfactoriamente. No se ejecutó CI remota del nuevo cambio.
- Validación específica con Vitest sobre tests/integration/workshop.test.ts, ocho escenarios iniciales aprobados. Se ampliaron a diez antes del cierre.
- Validación consolidada local en Windows y PostgreSQL 18 efímero, loopback 55432. npm run typecheck, lint, format:check y build aprobados. db:migrate desde vacío, db:migrate:undo de MP-04, db:migrate y db:migrate:status sin pendientes. También se ejercitó la actualización con propietario MP-02 y esquema MP-03 existentes y la negativa de reversión con historial.
- npm test, 71 casos en ocho archivos, 33 unitarios y 38 de integración. Cero fallos y omisiones. Incluye autorización, validación, visibilidad, CTA y calendario, slugs, edición concurrente, enlaces con FK, privacidad, archivo concurrente, rollback de auditoría, proyecciones y límites de home.
- Contrato OpenAPI parseado, referencias locales resueltas y 67 operaciones. El clúster temporal se detuvo. Sin pruebas sobre producción o desarrollo, proveedores o frontend. No se repitió la suite tras cambios solo documentales.
