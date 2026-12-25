# BE-MP-18 · Cambios

- Entorno: `DATABASE_URL` sin conflictos, desarrollo solo local, base remota fuera de Railway solo con permiso explícito, `undo`/`seed` solo locales, pool e IP de cliente configurables.
- Migraciones con cerrojo y verificación de historial; readiness exige el esquema al día; scheduler y worker lo esperan.
- Anulación auditada de movimientos manuales no consumidos (aprobada por el propietario) y liberación de casos.
- Límite de intentos por cuenta, envío de avisos tras responder, reintento de interbloqueos, historial protegido.
- Adaptadores Resend y Twilio, deshabilitados. Reintento manual de avisos hasta 10.
- Almacenamiento: validación y límites comunes; sin adaptador de producción.
- Imagen con Tesseract y español; trabajo `image` en CI.
- Resumen operativo: consulta lenta corregida.

Migraciones 202612240005 y 202612240006. Sin dependencias nuevas.

## 2026-12-25 · Cookie de sesión configurable

`SESSION_COOKIE_SAME_SITE` (`strict` por defecto, `none` para un frontend en otro sitio, con `Partitioned`). Aplica a las cookies de refresco de administración y clientes. Sin migraciones.

## Almacenamiento de medios (2026-12-25)

- `MEDIA_BUCKET` y `MEDIA_CREDENTIALS_BASE64` guardan las imágenes en Cloud Storage (Firebase Storage), sin dependencias nuevas. Sin ambas, producción sigue respondiendo 503.
