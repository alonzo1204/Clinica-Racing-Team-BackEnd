# Clínica Racing Team · Backend

MP-01 entrega infraestructura y health checks. [Alcance V2.2](docs/planning/PROJECT_SCOPE.md) · [Estado](docs/handoff/CURRENT_STATUS.md) · [Arquitectura](docs/architecture/ARCHITECTURE.md).

## Inicio local en Windows

Node 24.x, npm 11 y PostgreSQL accesible. Probado con 18. Docker es opcional. Desde la raíz del backend, si aún no existe .env, preparar una copia local.

```powershell
npm ci
Copy-Item .env.example .env
```

Completar DB_USER y DB_PASSWORD en el archivo privado antes del arranque. No publicar .env ni utilizar credenciales productivas. El entorno del proceso prevalece sobre el archivo. No se necesitan secretos de autenticación, mensajería ni pagos. Los campos de base vacíos en las plantillas son deliberados.

- **PostgreSQL instalado.** Usar una base de desarrollo autorizada y un rol dedicado. Ajustar host, puerto y nombre en .env. Solicitar aprovisionamiento si no existe. El servidor no crea la base ni migra al iniciar.
- **Compose opcional.** Elegir un puerto libre en .env, por ejemplo DB_PORT=5433 si 5432 ya está ocupado. Usar DB_HOST=127.0.0.1. Ejecutar `docker compose up -d postgres` y comprobar `docker compose ps`. Volumen persistente crt_pg. Las variables de inicialización se aplican al volumen nuevo. No borrar volúmenes para solucionar credenciales.
- **Imagen de aplicación opcional.** `docker build -t crt-backend .` produce una imagen de ejecución sin CLI de desarrollo. Inyectar entorno en tiempo de ejecución. Dentro del contenedor usar HOST=0.0.0.0 y DB_HOST accesible desde su red, puerto interno de PostgreSQL 5432 si comparten red. No incluir archivos de secretos en el build.

```powershell
npm run dev
# Alternativa compilada tras detener el proceso de desarrollo
npm run build
npm start
```

## Variables

| Nombre | Significado |
|---|---|
| NODE_ENV | development, test o production. Para comandos de prueba establecer test en el proceso antes de arrancar y usar .env.test. |
| APP_NAME, APP_VERSION | Nombre y versión públicos para registros. |
| APP_TIMEZONE, APP_CURRENCY | Zona horaria y código de tres letras. America/Lima y PEN son provisionales. |
| HOST, PORT | Interfaz y puerto HTTP, por defecto de la plantilla 127.0.0.1 y 3000. |
| API_PREFIX | Prefijo versionado /api/v1. Actualizar contrato si cambia. |
| LOG_LEVEL | trace, debug, info, warn, error, fatal o silent. |
| DB_HOST, DB_PORT | Servidor y puerto PostgreSQL. |
| DB_NAME, DB_USER, DB_PASSWORD | Base, rol y clave del entorno. Valores obligatorios. |
| DB_SSL | Solo true o false. Con true se verifica el certificado. Usar CA confiable para conexiones remotas. |
| CORS_ORIGINS | Orígenes exactos separados por comas, sin rutas, barra final ni comodines. |
| HTTP_BODY_LIMIT | Límite JSON en kb o mb, ejemplo 1mb. |
| RATE_LIMIT_WINDOW_MS, RATE_LIMIT_MAX_REQUESTS | Ventana en ms y máximo por IP del proceso. Proxy no confiable por defecto. |

## HTTP y operación

[OpenAPI 3.1](openapi.json) es estático. Sin documentación interactiva expuesta. Probar con `Invoke-RestMethod http://127.0.0.1:3000/api/v1/health/ready`.

| GET | Respuesta |
|---|---|
| /api/v1/health | 200, estado mínimo ok |
| /api/v1/health/live | 200, live sin consultar base |
| /api/v1/health/ready | 200 ready o 503 si falla la sonda PostgreSQL o supera 2,5 s |

El arranque exige conexión inicial. La respuesta exitosa contiene success, data y meta. Los errores usan success=false, error.code, error.message y requestId. Encabezado X-Request-ID generado por servidor. Cierre SIGINT o SIGTERM con tope de 10 s.

## Migraciones

Ejecutar desde fuentes con dependencias de desarrollo instaladas y destino autorizado comprobado. Umzug con SequelizeStorage puede inicializar SequelizeMeta o SeedMeta incluso al consultar estado. Sin migraciones ni semillas de ejemplo.

- `npm run db:migrate:status` muestra aplicadas y pendientes.
- `npm run db:migrate` aplica pendientes por orden de nombre.
- `npm run db:migrate:undo` revierte la última explícitamente. Requiere historial y revisión del impacto. No usar como prueba en datos existentes.
- `npm run db:seed` ejecuta semillas pendientes.

Al incorporar el primer cambio crear src/database/migrations o src/database/seeders según corresponda. Convención YYYYMMDDHHmmss-nombre.ts con exportaciones up y down que reciben context de tipo QueryInterface. Definir transacción explícita y reversibilidad. Los directorios vacíos no se versionan. No ejecutar estos comandos desde la imagen final.

## Calidad y pruebas

```powershell
npm run typecheck
npm run lint
npm run format:check
npm run test:unit
npm run test:integration
npm test
```

`npm run format` reescribe fuentes y configuración. Vitest y Supertest no necesitan un servidor ya abierto. Sin .env.test se omite la prueba de integración real. Para habilitarla copiar .env.test.example a .env.test y configurar una clave sintética de un clúster aislado autorizado. Vitest usa NODE_ENV=test. Único destino admitido 127.0.0.1, puerto 55432, base clinica_racing_team_test, rol crt_test. No reutilizar la instancia de desarrollo. La prueba consulta identidad de base y rol y verifica readiness sin escritura. Si el archivo existe y el destino falla, la prueba falla explícitamente. CI utiliza un servicio PostgreSQL efímero.

## Diagnóstico

- Error de arranque. Revisar variables obligatorias, puerto HTTP libre, permiso del rol y acceso a PostgreSQL. No compartir el archivo .env.
- 403 por origen. Comprobar esquema, dominio y puerto exactos del navegador.
- 413 o 429. Revisar tamaño del JSON o esperar el fin de la ventana de cuota.
- 503. Revisar latencia y pool de PostgreSQL. Liveness no acredita disponibilidad de datos.
- Base de pruebas rechazada. Revisar variables heredadas de la terminal y usar solo el destino aislado. No relajar la protección.
- CLI sin pendientes. Es el resultado esperado en MP-01. La primera migración real llegará con un módulo aprobado.
