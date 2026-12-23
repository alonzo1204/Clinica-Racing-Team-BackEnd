# Pendientes tras MP-02

- BLOQUEADO POR PROVEEDOR para entrega real, verificación y recuperación pública efectiva. Elegir correo y SMS, aprobar credenciales externas, origen de enlaces, callback autenticado, presupuesto y regiones. Verificar SMS en Perú antes del lanzamiento. Sin bypass operativo. Procedimiento de contingencia en README.
- Un operador autorizado debe configurar JWT_SECRET y OTP_SECRET independientes, aplicar migración e inicializar propietario para cada instalación nueva. Restringir acceso al rol de base y a la CLI.
- Validar topología HTTPS same-site, CORS, CSRF y renovación de una sola petición a la vez en Angular. Limitador HTTP por proceso. Revisar proxy, límites distribuidos y retención de eventos antes del despliegue.
- La solicitud pública de recuperación despacha en proceso tras responder. Puede perderse ante reinicios. Evaluar outbox durable antes de habilitar proveedor real. Evaluar latencia del verificador gestionado bajo bloqueo, política de recuperación del propietario y privilegios iniciales.
- Docker y CI aún sin evidencia de ejecución. Requiere revisión del propietario antes de MP-03.
