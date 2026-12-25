# BE-MP-17 · Guía de integración para el frontend

El contrato es [openapi.json](../../openapi.json) (OpenAPI 3.1). Una prueba comprueba que sus rutas coinciden exactamente con las registradas y que sus referencias resuelven. No define `operationId`; un cliente tipado generado (por ejemplo `openapi-typescript`, en el repositorio del frontend) debe usar rutas y métodos como claves.

## Base

- Base: `<origen de la API>/api/v1`. En desarrollo `http://localhost:3000/api/v1` con `CORS_ORIGINS=http://localhost:4200`.
- Éxito: `{ "success": true, "data": …, "meta": {} }`. Error: `{ "success": false, "error": { "code", "message" }, "requestId" }`. Decidir por `status` y `code`, no por `message`.
- Códigos: 400 BAD_REQUEST o VALIDATION_ERROR, 401, 403, 404, 409 CONFLICT (versión o estado; releer), 413, 415, 429, 503. Mostrar o registrar `requestId` (también en X-Request-ID).
- Los objetos de entrada son estrictos: un campo desconocido da 400.
- Paginación: `page` y `pageSize` (máximo por ruta según OpenAPI); los listados devuelven `items`, `page`, `pageSize` cuando aplica. No suponer un total.
- Dinero: cadenas decimales (`"20.50"`), nunca números. Fechas ISO 8601 con zona.

## Sesiones

| | Administrador | Cliente |
|---|---|---|
| Ingreso | `POST /admin/auth/login` | `POST /customer/auth/login` |
| Renovación | `POST /admin/auth/refresh` | `POST /customer/auth/refresh` |
| Cookie (HttpOnly, Secure, SameSite=Strict) | `__Host-crt-refresh` | `__Host-crt-customer-refresh` |

- `accessToken` dura 300 s: guardarlo en memoria y enviarlo como `Authorization: Bearer`. No usar localStorage.
- Refresh: máximo 7 días, 12 h de inactividad. **Serializar las renovaciones** (una en curso a la vez, también entre pestañas): reutilizar un refresh rotado revoca la familia.
- Peticiones con cookie: `credentials: "include"`.
- Toda escritura en `/admin`, `/customer` y compra pública necesita `Origin` permitido (lo pone el navegador) y `X-CRT-CSRF: 1`.
- Producción: frontend y API en el mismo sitio. En desarrollo no mezclar `localhost` y `127.0.0.1`. El comportamiento de las cookies Secure sobre http local no se verificó en navegador.
- Otros esquemas: `Guest <token>` (invitado, 24 h) y `Purchase <token>` (consulta de una compra, 15 min).

## Recorridos

- Catálogos: `/public/home`, `/public/products`, `/public/motorcycles`, `/public/search`, `/public/promotions`; imágenes en `/public/media/{id}/{variant}`.
- Servicios y contenido: `/public/services`, `/public/banners`, `/public/gallery`, `/public/cms/{key}`. Contacto comercial por los enlaces `wa.me` que entrega la API.
- Sorteos: `/public/raffles`, `…/{slug}`, `prizes`, `terms`, `status`, `results`.
- Compra de invitado: `POST /public/raffles/{slug}/guest-session` → `GET …/payment-methods` → `POST …/purchases` con `units`, `termsId`, `accepted: true`, `idempotencyKey` (UUID v4; reutilizar al reintentar) y `guest`.
- Comprobante: `POST /customer/purchases/{id}/attempts`, cuerpo binario JPEG, PNG o WebP (no multipart) con `X-Purchase-Version`, `X-Method-Id`, `X-Amount`, `X-Reference`, `X-Operation-At`. Tras un rechazo se envía otro intento.
- Perfil y compras: `/customer/profile`, `/customer/purchases`, `…/{id}/tickets`.
- Administración: `GET /admin/auth/me` entrega los permisos; ocultar menús según ellos, sin sustituir la autorización del servidor. `GET /admin/roles` y `/admin/roles/permissions` describen la matriz.
- Operación: `/admin/operations/*`, `/admin/automation/*`.

## Qué no funciona todavía

Mientras no se activen Resend y Twilio no se puede activar una cuenta de cliente, verificar contactos ni recuperar acceso de invitado, tampoco en desarrollo. El recorrido de invitado hasta enviar el comprobante sí funciona en desarrollo. En producción las cargas de archivos responden 503.

## Cambios de contrato en BE-MP-18

- `POST /admin/payment-movements/{id}/void` con `version`, `reason` y `note` (permiso `payment.void`); estado nuevo `VOIDED`, que también es filtro del listado, y `voiding` en el detalle. Actualizar clientes con enumeraciones cerradas.
- `RELEASE` en la resolución de casos cuyo revisor está desactivado.
- El ingreso puede responder 429 por cuenta además de por IP.
- Registro, olvido y acceso de invitado responden antes de enviar.
- El canal `EMAIL_LINK` envía un código para pegar, no un enlace con el código.

## Cambios de contrato en BE-MP-17

Ninguno incompatible. Aditivos: `GET /health/automation`; `timeToleranceSeconds` opcional en approve y reconcile; `scope` en el detalle de un movimiento (actualizar clientes con esquemas cerrados); más resultados `AMBIGUOUS` posibles.

## Producción

API: https://clinica-racing-team-backend-production.up.railway.app/api/v1. Frontend permitido: https://clinica-racing-team.web.app. Enviar `credentials` y `X-CRT-CSRF: 1`.
