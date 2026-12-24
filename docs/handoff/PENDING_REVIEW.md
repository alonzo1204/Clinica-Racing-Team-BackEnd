# Revisión tras MP-09

- Aprobar contenido real, permisos de imagen, destinos HTTPS y cualquier ampliación de permisos del operador. Revisar que el texto libre y fotos no identifiquen clientes ni vehículos de terceros. La visibilidad del medio público es independiente de la entrada.
- Mantener media_references y el bloqueo de recursos al incorporar futuros propietarios. Las asociaciones de contenido archivado siguen protegidas. Retención y eventual eliminación pendientes.
- MP-03 mantiene almacenamiento local solo para desarrollo y pruebas. Producción sin proveedor de objetos aprobado. Pendientes respaldo, retención de auditoría, evaluación antimalware y revisión de capacidad.
- MP-02 mantiene proveedores reales de correo y SMS deshabilitados. Definir proveedores, presupuesto, orígenes, regiones y entrega efectiva antes de V1, con SMS_OTP obligatorio.
- Docker local pendiente. CI remota de MP-05 satisfactoria. Esperar aprobación del propietario antes de otra fase.

- Revisar las propuestas MP-05 en DECISIONS, incluyendo profundidad, atributos, referencias, compatibilidades, acceso del operador, moneda, dominio y ruta pública. Confirmar el teléfono comercial y validar los datos antes de publicar. Ejecutar la migración solo en el entorno autorizado.

- Confirmar propuestas MP-06 en DECISIONS, ruta pública, segmentos, rangos, estados y política de conservación de unidades. Validar derechos de fotos, privacidad y exactitud de fichas antes de cargar datos. Sin despliegue.

- MP-07 requiere revisar D17, solapamientos, vocabulario de demanda, umbrales de similitud, capacidad de búsqueda y política de conservación. No se ha habilitado purga automática. Comprobar la configuración de logs de proxy antes de producción para excluir consultas. Sin despliegue.

- MP-08 requiere aprobar bases reales, privacidad, inmutabilidad, fechas y políticas de cancelación. Revisar [decisiones de MP-09 y MP-10](../planning/DECISIONS.md) antes de aceptar operaciones. MP-09 integra cupos y actividad comercial. Pendientes conciliación y adjudicación.

- Revisar propuestas MP-09 para D14–D17 y dependencias MP-10/11/12. La falta de correo bloquea alta, recuperación, cambio de correo y prueba de titularidad. Sin SMS no se valida ni cambia el teléfono. Falta almacenamiento productivo para comprobantes y QR. Revisar retención, cifrado, antimalware, límites, datos de cobro y privacidad de encabezados. No habilitar ventas reales con este alcance.

## MP-10 · Motor de tickets

Validar anchos y límites de bloque frente a capacidad real, conciliación LEGACY MP-11/13 y política de anulación. Sin aprobación de pagos, entrega MP-12, automatización MP-14 ni ganadores. Mantener bloqueos de lanzamiento previos.

## MP-11 · Validación de pagos y conciliación

Revisar las decisiones financieras y casos ambiguos antes de operar. No hay reembolso, OCR, PayCap, Telegram, correo ni SMS operativos. Sin trabajadores de entrega. La emisión comercial diferida aún exige conciliación y congelamiento MP-13. Revisar permisos y compatibilidad de eventos históricos.

## MP-12 · Acceso privado y notificaciones

Pendientes proveedores reales y validación de correo y SMS, conservación de evidencias, proceso de conciliación de envíos inciertos y límites de reenvío. MP-13 debe confirmar emisión completa antes de avisar. MP-14 programará el procesamiento y la recuperación. MP-15 revisará tolerancias horarias y referencias ambiguas de MP-11. No hay envíos reales ni despliegue.

## MP-13

Revisar reglas externas y múltiples premios antes de adjudicar esos eventos. El hash no garantiza verificabilidad pública independiente. Ampliar el catálogo por lotes verificados, confirmar licencias de fotos, stock y precios. Las simulaciones financieras continúan únicamente en pruebas. Definir política de acceso y retención de respaldos. Sin inicio de MP-14.
