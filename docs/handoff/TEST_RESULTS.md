# MP-07 · Verificación local

- PostgreSQL 18 aislado con datos sintéticos. Tras corregir el alias SQL de similitud pasaron los cinco grupos específicos. La ejecución consolidada pasó 85 pruebas en 11 archivos.
- Se comprobaron identificadores y aproximaciones, duplicados, visibilidad, sinónimos, precios y desempates, banners, destacados, recomendaciones, eventos, privacidad, concurrencia, permisos y rollback de auditoría.
- Typecheck, lint y build correctos. El chequeo de formato estándar detectó CRLF en cinco archivos intactos de MP-06. Sus contenidos de Git pasan Prettier. La comprobación local completa pasó con detección automática de fin de línea.
- Umzug aplicó seis migraciones desde cero. Reversión y reaplicación de MP-07 correctas sin pendientes. Reversión con historial bloqueada. OpenAPI contiene 140 operaciones con referencias internas resueltas. Evidencia de CI en GitHub Actions.
