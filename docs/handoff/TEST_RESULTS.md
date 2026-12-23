# MP-01 · Evidencia local

Windows, Node 24.19.0, npm 11.17.0 y PostgreSQL 18.4. Pruebas con configuración sintética. Sin conexión de prueba a la instalación de datos existente.

| Comando o verificación | Resultado |
|---|---|
| npm install y actualización de eslint y @eslint/js a 10 | Instalación y lockfile generados. Avisos de obsolescencia transitiva y de script esbuild. |
| npm run typecheck | VERIFIED, sin errores. |
| npm run lint | VERIFIED, sin errores. |
| npm run format:check | Primera revisión señaló src/shared/middleware/http.ts. Tras reformatear ese archivo pasó. |
| npm run build | VERIFIED, tsc generó dist. |
| npm run test:unit | 25 aprobadas, 0 fallidas. Configuración, lista de pruebas, HTTP, límites, errores y sonda fallida o lenta. |
| npm test | 26 aprobadas en 3 archivos, 0 fallidas y 0 omitidas. Incluye las mismas 25 y una integración real con lectura de base y rol y readiness por Supertest. |
| npm run db:migrate:status, npm run db:migrate, npm run db:seed | Historial y listas vacías, comandos exitosos sobre clúster temporal. Solo metadatos técnicos. |
| Node importando dist/server.js con entorno test | Puerto 39764, GET /api/v1/health/ready devolvió 200 y ready. SIGTERM emitida dentro del proceso, cierre HTTP y PostgreSQL registrado. |
| git check-ignore | .env, .env.test y dist/server.js ignorados. |

Se inicializó un clúster temporal en loopback puerto 55432 con initdb, pg_ctl y createdb, se detuvo al terminar y se retiró la copia temporal .env.test. El servicio PostgreSQL preexistente continuó en ejecución.

No se ejecutaron undo ni migraciones de dominio por ausencia de historial. Docker no disponible en PATH. GitHub Actions no ejecutado. npm ci está configurado en CI, instalación local realizada mediante npm install. Sin pruebas OTP en esta fase.
