# Revisión tras MP-08

- Aprobar contenido real, permisos de imagen, destinos HTTPS y cualquier ampliación de permisos del operador. Revisar que el texto libre y fotos no identifiquen clientes ni vehículos de terceros. La visibilidad del medio público es independiente de la entrada.
- Mantener media_references y el bloqueo de recursos al incorporar futuros propietarios. Las asociaciones de contenido archivado siguen protegidas. Retención y eventual eliminación pendientes.
- MP-03 mantiene almacenamiento local solo para desarrollo y pruebas. Producción sin proveedor de objetos aprobado. Pendientes respaldo, retención de auditoría, evaluación antimalware y revisión de capacidad.
- MP-02 mantiene proveedores reales de correo y SMS deshabilitados. Definir proveedores, presupuesto, orígenes, regiones y entrega efectiva antes de V1, con SMS_OTP obligatorio.
- Docker local pendiente. CI remota de MP-05 satisfactoria. Esperar aprobación del propietario antes de otra fase.

- Revisar las propuestas MP-05 en DECISIONS, incluyendo profundidad, atributos, referencias, compatibilidades, acceso del operador, moneda, dominio y ruta pública. Confirmar el teléfono comercial y validar los datos antes de publicar. Ejecutar la migración solo en el entorno autorizado.

- Confirmar propuestas MP-06 en DECISIONS, ruta pública, segmentos, rangos, estados y política de conservación de unidades. Validar derechos de fotos, privacidad y exactitud de fichas antes de cargar datos. Sin despliegue.

- MP-07 requiere revisar D17, solapamientos, vocabulario de demanda, umbrales de similitud, capacidad de búsqueda y política de conservación. No se ha habilitado purga automática. Comprobar la configuración de logs de proxy antes de producción para excluir consultas. Sin despliegue.

- MP-08 requiere aprobar bases reales, privacidad, inmutabilidad, fechas y políticas de cancelación. Revisar [decisiones de MP-09 y MP-10](../planning/DECISIONS.md) antes de aceptar operaciones. Faltan cupos reales, actividad comercial, pagos y adjudicación. Sin despliegue ni inicio de MP-09.
