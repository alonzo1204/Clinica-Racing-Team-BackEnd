# BE-MP-18 · Preparación para Railway y adaptadores

Implementado en la rama mp-18/railway-production-provider-readiness, con PR hacia main **sin fusionar**: fusionar despliega en Railway y requiere tu autorización. Veredictos: implementación SÍ salvo almacenamiento de producción (R2 pendiente), integración frontend SÍ, producción NO. Nada desplegado, configurado ni activado. Migraciones 202612240005 y 202612240006 aplicadas en desarrollo el 2026-12-24 con autorización del propietario (copia previa comprobada; 579 filas conservadas; 18 migraciones); sin aplicar en Railway.

[Despliegue](RAILWAY_DEPLOYMENT_GUIDE.md) · [Proveedores](PROVIDER_SETUP_GUIDE.md) · [Bases de datos](CLOUD_DATABASE_SAFETY.md) · [Implementación](LATEST_IMPLEMENTATION.md) · [Pruebas](TEST_RESULTS.md) · [Pendientes](PENDING_REVIEW.md)

## 2026-12-25 · Sesión entre sitios

PR #14 fusionado y API desplegada en Railway. El propietario autorizó `SESSION_COOKIE_SAME_SITE=none` para el frontend en https://clinica-racing-team.web.app y la fusión en main.

- Imágenes en Cloud Storage (pedido del propietario, 2026-12-25).
