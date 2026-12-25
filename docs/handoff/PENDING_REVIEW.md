# Revisión tras BE-MP-18

**Autorizar antes de fusionar** (despliega en Railway): seguir los pasos previos de [RAILWAY_DEPLOYMENT_GUIDE](RAILWAY_DEPLOYMENT_GUIDE.md): copia comprobada, historial de migraciones, variables, comando previo, healthcheck y Wait for CI.

- `.env` local apunta a la PostgreSQL de Railway: restaurar la configuración local y rotar la contraseña.
- Aprobar o descartar Cloudflare R2.
- Crear cuentas y dominio de Resend y Twilio; Uptime Kuma; autorizar Telegram.
- Fijar tolerancia horaria y retención (la auditoría ahora es solo de inserción).
- Proteger main: PR obligatorio, checks `check` e `image`, sin push directo ni forzado.
- `scripts/backup-dev.mjs` lee `.env` antes que `.env.local`: con `.env` apuntando a otra base, se detiene.
- Pruebas con límite de 5 s y de 20 s fallan a veces con la máquina cargada.

## 2026-12-25

- Probar inicio de sesión, recarga y cierre desde web.app; algunos navegadores bloquean cookies de terceros. Un dominio propio permitiría volver a `strict`.
- Railway sin comando previo ni healthcheck.

- Medios: crear el bucket y la cuenta de servicio, configurar las dos variables en Railway y volver a subir las imágenes registradas sin archivo.
