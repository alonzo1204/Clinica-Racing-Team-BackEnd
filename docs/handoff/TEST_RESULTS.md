# BE-MP-18 · Resultados locales

PostgreSQL 18.4 desechable en 127.0.0.1:55432. Proveedores siempre con `fetch` simulado; nada contra Railway.

- typecheck, ESLint, Prettier (fin de línea auto) y build correctos.
- Suite: 21 archivos y 186 pruebas aprobadas; 1 omitida (OCR real, sin Tesseract local). Línea base: 148, 1 fallo por tiempo y 1 omitida.
- Con la máquina cargada hubo ejecuciones con hasta 4 fallos por tiempo agotado (commerce y procesos hijos); aislados y en la ejecución final pasaron.
- Incluye migración de vacío a 18, reversión completa y reaplicación, contrato OpenAPI, anulación contra aprobación concurrente y rechazo de comandos destructivos remotos.
- Base de desarrollo permanente, solo lectura: 16 migraciones, incluida 202612240004.
- npm audit (producción): 2 moderadas (uuid vía sequelize).

Revisión con Opus (solo lectura): sin críticos; 2 altos, 5 medios y 4 bajos. Corregidos 10; el de reversión de configuración quedó documentado.

## CI (GitHub Actions)

Trabajos `check` e `image` aprobados en el commit e3e8572. En la imagen: Tesseract con `spa`, un comprobante sintético reconocido en 222 ms (proceso padre 79 MB), migración, arranque de API, scheduler y worker, health live/ready/automation y apagado ordenado. Memoria en reposo: API 91 MiB, scheduler 69 MiB, worker 71 MiB.

La primera ejecución de `image` falló: con `npm start`, `SIGTERM` no llegaba al apagado ordenado. Se arranca con `node` directamente.

No ejecutado: Docker en local, Railway, proveedores reales, carga.

## 2026-12-25 · Cookie de sesión

PostgreSQL aislado: 188 aprobadas, 1 omitida; typecheck, ESLint, Prettier y build correctos. No probado un inicio de sesión real desde web.app.

## Almacenamiento de medios (2026-12-25)

- `typecheck`, `lint`, `build` y unitarias (82/82) correctos; integración no ejecutada en local (sin PostgreSQL aislado), queda para CI. Sin prueba contra un bucket real.
