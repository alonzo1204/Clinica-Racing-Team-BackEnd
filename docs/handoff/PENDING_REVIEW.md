# Revisión tras MP-01

- Validar Dockerfile y Compose en equipo con Docker, y workflow en GitHub cuando se autorice publicar. Probar up/down con la primera migración real en entorno aislado. Revisar dependencias transitivas obsoletas antes de liberar.
- Revisar límite por proceso, proxies de confianza, certificados y presupuesto de conexiones antes de escalar. No configurar proxy abierto. El contrato OpenAPI estático debe mantenerse junto al código.
- MP-02 requiere autorización y delimitación de sesiones, credenciales, permisos, recuperación, canales y políticas de consumo. Ver [arquitectura de verificación](../architecture/ARCHITECTURE.md) y [decisiones](../planning/DECISIONS.md). Selección de proveedores, presupuesto y credenciales de prueba antes de integrar envíos. Sin proveedor operativo, canal deshabilitado. SMS real obligatorio antes de V1.
- Pendientes posteriores de negocio en DECISIONS. No implementar fases comerciales como parte de identidad.
