# BE-MP-17 · Resultados locales

PostgreSQL 18.4 efímero aislado en 127.0.0.1:55432. typecheck, ESLint, Prettier (fin de línea auto), build y `npm ci` en copia limpia correctos. Suite completa con 3 procesos: 18 archivos y 149 pruebas aprobadas; 1 archivo con 1 prueba omitida (OCR real, sin Tesseract). Línea base previa: 142 y 1 omitida. Incluye concurrencia, caídas de procesos (SIGKILL), permisos y contrato OpenAPI frente a rutas registradas.

Fuera de la suite, sobre la misma base desechable:

- Migración desde vacío, reversión de las 16 y reaplicación, con `dist` y `tsx`.
- Restauración de la copia de desarrollo previa a MP-16 (14 migraciones) y actualización a 16 sin cambios en filas existentes; la 202612240004 se revirtió y reaplicó antes de añadirle el índice (con el índice la cubre la suite).
- API, scheduler y worker compilados: `/health/automation` 503, 200 y 503 tras matar ambos; `/health/ready` 503 con la base detenida.
- Instalación `npm ci --omit=dev` con migrador operativo, antes del override de semver.
- Rendimiento en [PERFORMANCE_BASELINE](PERFORMANCE_BASELINE.md).

npm audit: 2 moderadas (uuid vía sequelize). No ejecutado: OCR real, imagen Docker, proveedores reales, carga concurrente.

Una revisión con Opus (solo lectura) no halló críticos; de sus 3 altos se corrigieron 2 y la anulación de movimientos queda para decisión.
