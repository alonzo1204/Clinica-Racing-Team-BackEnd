# Evidencia MP-02

Windows, Node 24, clúster PostgreSQL 18 temporal exclusivo en loopback 55432, datos sintéticos y adaptadores de memoria. Servicio preexistente fuera de pruebas. Clúster temporal detenido y .env.test temporal retirado.

- npm run db:migrate → db:migrate:status → db:migrate:undo → db:migrate y npm run admin:bootstrap por tubería. Éxito en base aislada. Rollback vacío y rechazo sobre evidencia cubiertos también por integración.
- Primer typecheck detectó campo phone_verified_at omitido y después tipo desconocido en hook de prueba. Ambos corregidos. Ejecuciones parciales previas de test:unit y test:integration aprobadas.
- Validación consolidada final. npm run typecheck, lint, format:check y build pasaron. npm test pasó 48 casos en 5 archivos, 29 unitarios y 19 de integración, sin fallos ni omisiones. Incluye cobertura MP-01.
- Probados login, bloqueo, expiración, revocación, concurrencia de rotación y consumo, aislamiento RBAC y de propósito, reenvíos, límites, OTP gestionado y local, recuperación, enumeración y ausencia o fallo del proveedor.
- Tras pasar las pruebas, PowerShell trató una advertencia LF/CRLF de Git como error. Repetición independiente de git diff --check con código 0. Sin cambios de configuración global.
- No ejecutados Docker, GitHub Actions, navegador Angular ni envíos reales. La aceptación simulada de envío no demuestra entrega externa.
