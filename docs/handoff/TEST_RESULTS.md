# MP-06 · Validación local

- PostgreSQL 18 aislado, datos sintéticos. Pasaron los cuatro grupos específicos de integración de motocicletas y la validación consolidada con 80 pruebas en 10 archivos.
- Cobertura de roles, marcas, solapamientos, unidades nuevas y usadas, copia independiente, tipos, importes, visibilidad, filtros, WhatsApp, medios, versionado concurrente y rollback de auditoría.
- Typecheck, lint, format:check y build correctos. Umzug aplicó cinco migraciones desde cero, revirtió la última en vacío y la reaplicó sobre MP-05 sin pendientes. Se verificó el bloqueo con datos existentes.
- OpenAPI con 110 operaciones y referencias locales resueltas. Sin pruebas en desarrollo o producción. CI remota consultable en GitHub Actions.
