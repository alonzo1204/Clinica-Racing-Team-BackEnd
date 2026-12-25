# BE-MP-18 · Configuración de proveedores

Aprobar un proveedor permitió escribir su adaptador. No se crearon cuentas ni credenciales, no se envió ningún mensaje y todo sigue deshabilitado. Contratos verificados en la documentación oficial el 2026-12-24.

## Resend (correo)

1. Crear la cuenta y verificar un dominio propio: añadir los registros SPF y DKIM que muestra Resend, y un TXT `_dmarc` (empezar con `p=none` y un buzón de informes; endurecer después).
2. Crear una clave con permiso solo de envío.
3. En API y worker: `EMAIL_ENABLED=true`, `RESEND_API_KEY`, `EMAIL_FROM` (del dominio verificado), `PUBLIC_SITE_ORIGIN`.
4. Activar en `/admin/automation` las definiciones `delivery.events`, `delivery.dispatch` y `delivery.recover`. Los avisos que quedaron `DISABLED` se reintentan uno a uno desde la API de entregas.
5. Probar con una dirección propia antes de abrir al público.

Comportamiento: clave de idempotencia (24 h); 429, 401, 403 y 5xx se reintentan solos hasta 3 veces (a los 5 minutos y a la hora); después un administrador puede reencolar hasta 10. 400 y 422 son definitivos. Sin respuesta queda `UNCERTAIN`: no se reenvía solo y puede reencolarse a mano durante 23 horas. No hay webhooks de entrega o rebote: `SENT` significa aceptado por Resend. El código de verificación va en el cuerpo, nunca en una URL, así que el frontend debe ofrecer un campo para pegarlo (también en el canal `EMAIL_LINK`).

## Twilio (SMS)

Se usa **Programmable Messaging**, no Verify: el código, la caducidad, los intentos y el uso único ya viven en el backend; Verify duplicaría ese estado y se consultaría dentro de una transacción.

1. Crear la cuenta y una API Key (no usar el Auth Token principal).
2. Crear un Messaging Service (o un número de origen).
3. En "Geo permissions" habilitar solo Perú. Configurar alertas de gasto.
4. En API: `SMS_ENABLED=true`, `TWILIO_ACCOUNT_SID`, `TWILIO_API_KEY_SID`, `TWILIO_API_KEY_SECRET`, uno solo entre `TWILIO_MESSAGING_SERVICE_SID` y `TWILIO_FROM`, `SMS_DAILY_LIMIT` mayor que 0, `SMS_ALLOWED_PREFIXES=+51`.
5. Probar con un teléfono propio en cada operadora relevante.

Perú, según Twilio: sin SMS bidireccional; el remitente puede ser sustituido por la operadora; no prometer un nombre de remitente. Protección contra abuso: prefijo permitido (no consume cuota si se rechaza), 60 s entre envíos, cuotas por destinatario e IP y límite diario. No hay reintento automático porque Twilio no ofrece clave de idempotencia.

## Tesseract (OCR)

Incluido en la imagen (Tesseract 5 de Debian bookworm con `spa`). Para activarlo: `OCR_TESSERACT_PATH=/usr/bin/tesseract` en worker y API, y activar `evidence.extract`. Nunca aprueba pagos.

## Uptime Kuma

Alojarlo **fuera** del proyecto de Railway que vigila. No desplegado.

| Monitor | URL | Intervalo / reintentos |
|---|---|---|
| Vida | `https://<api>/api/v1/health/live` | 60 s / 2 |
| Preparación (incluye PostgreSQL y esquema) | `…/health/ready` | 60 s / 3 |
| Scheduler y worker (latidos) | `…/health/automation` | 120 s / 3 |

Activar la expiración de certificado (30, 14 y 7 días). Notificación por Telegram configurada en Kuma, con repetición cada 30 minutos mientras siga caído; si nadie responde en una hora, avisar por un segundo canal. No exponer PostgreSQL.

## Telegram de la aplicación

Sigue con `TELEGRAM_ENABLED=false`. Requiere tu autorización, bot, chats, variables en scheduler y worker y reinicio.

## Cloudflare R2

**No aprobado.** No hay adaptador ni SDK; en producción las cargas y comprobantes responden 503. Preparado: claves seguras, límites de tamaño y tiempo comunes (`bounded`) y un único punto de conexión (`storageFor`). Al aprobarlo: bucket privado, adaptador S3 compatible, quitar el bloqueo de producción de `MediaService`, y migrar los archivos locales por lotes, comparando checksum, con las mismas claves y sin borrar el origen hasta verificar.

## PayCap

En STANDBY.
