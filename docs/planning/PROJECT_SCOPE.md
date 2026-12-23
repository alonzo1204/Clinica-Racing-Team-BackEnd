# Alcance oficial V2.2 · MP-01

Esta versión sustituye las opciones incompatibles del [maestro histórico](../../PROYECTO-CLINICA-RACING-TEAM.md). APPROVED significa alcance autorizado en su fase, PROPOSED recomendación, PENDING decisión abierta y EXCLUDED fuera de V1. IMPLEMENTED exige cambios reales, VERIFIED evidencia registrada y BLOCKED un impedimento concreto. El [handoff](../handoff/CURRENT_STATUS.md) distingue el estado de ejecución. Ningún módulo comercial implementado en MP-01.


Decisiones APPROVED del propietario.

### 3.1. Plataforma pública del taller

- Información institucional.
- Servicios especializados.
- Galería de trabajos y proyectos.
- Banners y promociones.
- Información de contacto.
- Redes sociales.
- Ubicación y horarios.
- Contenido administrable desde el panel.
- Contacto comercial mediante WhatsApp.

El taller será presentado comercialmente.

No se desarrollará un ERP para la operación interna del taller.

### 3.2. Catálogo de productos

- Productos y repuestos.
- Marcas.
- Categorías.
- Imágenes.
- Descripciones.
- Precios.
- Promociones.
- Productos destacados.
- Compatibilidades cuando corresponda.
- Buscador.
- Filtros.
- Disponibilidad.
- Contacto y venta mediante WhatsApp.

El inventario comercial utilizará estados disponible y agotado.

No implementar inventario numérico, carrito ni checkout comercial.

### 3.3. Catálogo de motocicletas

- Motocicletas nuevas.
- Motocicletas usadas.
- Marcas y modelos.
- Especificaciones técnicas.
- Imágenes.
- Precios.
- Disponibilidad.
- Promociones.
- Publicaciones destacadas.
- Contacto y venta mediante WhatsApp.

No implementar reservas pagadas ni financiamiento automatizado en esta primera versión.

### 3.4. Sistema de sorteos

Contemplar:

- Eventos.
- Premios.
- Bases y condiciones.
- Participantes.
- Compras.
- Métodos de pago.
- Comprobantes.
- Validación de pagos.
- Generación de tickets.
- Consulta privada de participaciones.
- Entrega de tickets.
- Selección de ganadores.
- Reportes.
- Auditoría.
- Automatización.

Cada evento podrá configurar una modalidad de generación de tickets.

Modalidades aprobadas:

- INCREMENTAL_POOL.
- LEGACY.

INCREMENTAL_POOL permitirá generación progresiva de tickets por bloques.

LEGACY permitirá generación diferida o masiva según las reglas que se definan posteriormente.

Las modalidades compartirán los servicios de compras, pagos, auditoría y entrega.

Diseñar posteriormente mediante Strategy Pattern o una solución equivalente justificada.

No implementar todavía el motor de tickets.

### 3.5. Clientes

Soportar dos modalidades:

- Clientes registrados.
- Clientes invitados.

Separar conceptualmente:

- Identidad comercial.
- Cuenta de autenticación.
- Participante.
- Compra.
- Pago.
- Ticket.

Permitir que un invitado pueda convertirse posteriormente en cliente registrado.

La vinculación de compras anteriores deberá requerir verificación segura de titularidad.

No vincular compras automáticamente por coincidencia de DNI, correo o teléfono sin las verificaciones correspondientes.

### 3.6. Verificación de cuentas multicanal

Métodos obligatorios para V1:

- EMAIL_LINK: enlace temporal enviado por correo electrónico.
- EMAIL_OTP: código temporal enviado por correo electrónico.
- SMS_OTP: código temporal enviado mediante SMS.

Extensiones futuras:

- WHATSAPP_OTP.
- TOTP mediante aplicaciones Authenticator para administradores, sujeto a aprobación.

El OTP por SMS no debe considerarse una funcionalidad opcional de V1.

La verificación de correo y teléfono deberá manejarse independientemente.

La verificación de un canal demuestra control de ese canal, no necesariamente la identidad legal del usuario.

No asumir que verificar un correo implica verificar el teléfono o viceversa.

### 3.7. Validación de pagos

Modalidades aprobadas:

- Validación manual.
- Validación automática.

Contemplar posteriormente:

- Motor de conciliación.
- Integración con PayCap.
- Lectura de comprobantes mediante OCR cuando corresponda.
- Identificación de operaciones duplicadas.
- Prevención de reutilización de comprobantes.
- Cola de revisión manual.
- Auditoría de decisiones.
- Procesamiento idempotente.
- Reintentos controlados.

PayCap será una fuente de información para conciliación, no una autorización directa e incondicional para aprobar compras.

La aprobación automática requerirá evidencia confiable, autenticación de la fuente y cumplimiento de las reglas de negocio.

### 3.8. Selección de ganadores

Modalidades aprobadas:

- INTERNAL_DRAW.
- EXTERNAL_RESULT.

INTERNAL_DRAW:

- Selección interna mediante aleatoriedad criptográficamente segura.
- Conjunto de participaciones elegibles congelado.
- Registro auditable del procedimiento.

EXTERNAL_RESULT:

- Registro de resultados externos.
- Evidencia del procedimiento.
- Validación de elegibilidad.
- Auditoría administrativa.

Las reglas definitivas se establecerán en MP-13.

### 3.9. Automatización

Integraciones aprobadas:

- PayCap.
- Telegram.

Contemplar posteriormente:

- Apertura y cierre programado de eventos.
- Generación automática de bloques de tickets.
- Conciliación de pagos.
- Procesamiento de tareas persistentes.
- Reintentos.
- Alertas administrativas.
- Resúmenes mediante Telegram.
- Reportes.
- Promociones programadas.
- Monitoreo de errores.
- Detección de inconsistencias.
- Recuperación de operaciones fallidas.
- Monitoreo de consumo de proveedores OTP.
- Backups y recuperación.

La automatización deberá diseñarse como una capacidad transversal del sistema.

### 3.10. Exclusiones oficiales

No implementar dentro del alcance inicial:

- Suscripciones.
- Membresías.
- Duplicación de tickets.
- Pagos parciales.
- Abonos.
- Pases QR para ingreso presencial.
- Campañas masivas de correo.
- Órdenes de reparación.
- Gestión de mecánicos.
- Historial de mantenimiento.
- Gestión de citas del taller.
- Inventario numérico.
- Movimientos de almacén.
- Carrito comercial.
- Checkout comercial de productos y motocicletas.
- Logística de entregas.
- Financiamiento automatizado.

Los correos transaccionales y de verificación sí forman parte del alcance.

## Correspondencia con identificadores históricos

La referencia por ID describe capacidades, no aprueba detalles adicionales como formatos de exportación o plazos. G15 se contempla cuando proceda. INT05 amplía la compatibilidad de C17 con búsqueda personalizada. INT17 depende del modo del evento. Los actos de eliminación deben preservar el historial. Para D19 solo queda abierta la información comercial de terceros, sin financiamiento automatizado.

- APPROVED — A01, A03, A04, A07, A08, A09, B01, B02, B03, B04, B05, B06, B08, B09, B10, B11, B14, C01, C02, C03, C04, C05, C06, C08, C09, C10, C11, C12, C13, C14, C15, C17, C18, C20, D01, D02, D03, D04, D05, D06, D07, D08, D09, D10, D11, D12, D13, D14, D17, E01, E02, E03, E04, E06, E07, E08, E11, E12, E14, E19, E20, F01, F08, F09, F11, F12, F17, G01, G03, G04, G08, G13, G14, G15, G16, H01, H02, H03, H06, H07, I01, I03, I05, I06, I07, I08, INT10, INT12, INT13, INT14, INT15, INT16, INT18, INT19, INT20, INT21, INT25, INT26, INT30.
- EXCLUDED — C19, C21, C22, F14, F20, G02, I02.
- PENDING — A02, B07, B12, B13, C07, C16, C23, D16, D18, D19, D20, E21, F02, F03, F04, F05, F06, F13, F19, G09, G10, G11, G12, H04, H05, I04, INT05, INT17.
- PROPOSED — A05, A06, C24, D15, D21, E09, E05, E10, E13, E15, E16, E17, E18, F07, F10, F15, F16, F18, G05, G06, G07, G17, I09, I10, I11, I12, INT01, INT02, INT03, INT04, INT06, INT07, INT08, INT09, INT11, INT22, INT23, INT24, INT27, INT28, INT29.

## Inventario funcional

### A. Administración

- A07 auditoría de operaciones sensibles.

- A01 login administrativo, A02 JWT, A03 gestión y desactivación de administradores, A05 cambio de contraseña, A06 recuperación segura, A08 dashboard, A09 configuración del negocio.

- A04 matriz concreta de roles y permisos. Para un solo operador puede bastar propietario. Si hay equipo, separar administrador, editor de catálogo, validador de pagos y, solo con entradas, operador de acceso. No se requiere rol de mecánico.

### B. Inicio y taller

- B01 inicio, B03 información del taller, B04 presentación de servicios.

- B02 banners programables, B05 imágenes, B06 galería de trabajos con permiso de publicación, B08 horarios, B09 mapa, B10 WhatsApp, B11 redes, B14 promociones.

- B07 videos, B12 testimonios, B13 preguntas frecuentes. Definir si el contenido será fijo o administrable.

### C. Productos

- C01 alta, C02 edición, C03 baja o archivo, C04 visibilidad, C05 catálogo público.

- C06 categorías, C08 marcas, C09 galería ordenada con portada, C10 precio, C11 oferta, C12 destacados, C13 descripción y especificaciones, C14 búsqueda, C15 filtros de categoría, marca y precio, C18 disponible o agotado, C20 WhatsApp, C24 relacionados.

- C07 subcategorías, C16 SKU, C17 compatibilidad por moto, C19 stock numérico, C21 carrito, C22 venta en línea, C23 variantes por talla, color o medida.

### D. Motocicletas en venta

- D01 alta, D02 edición, D03 baja o archivo, D04 visibilidad, D05 catálogo público.

- D08 marcas, D09 modelos, D10 fotografías, D11 ficha técnica, D12 precio, D13 oferta, D14 destacados, D15 búsqueda y filtros, D16 disponible, reservada o vendida, D17 WhatsApp, D21 relacionadas.

- D06 nuevas, D07 usadas o ambas, D18 video, D19 financiamiento informativo externo, D20 comparador. Definir si habrá solicitudes de cotización o reservas en línea.

### E. Eventos y sorteos

- E01 alta, E02 edición, E03 baja o archivo, E04 activación, E06 fechas, E07 precio unitario, E08 cantidad, E09 portada, E11 descripción, E14 gestión de premios.

- E05 código único, E10 galería, E12 bases versionadas, E13 eventos simultáneos, E15 cuenta regresiva, E16 porcentaje vendido, E17 histórico, E18 enlace de transmisión, E19 publicación de ganadores. La gestión de resultados está confirmada.

- E20 selección interna o carga manual de resultados externos, E21 descuentos por volumen sin duplicación. Confirmar venta directa de tickets o si interesan sorteos promocionales por consumo, gratuitos o mixtos. No incorporar esas modalidades por defecto.

### F. Participantes y tickets

- inscripción de participantes, compra de tickets y consulta. Pendiente de decisión sobre obligatoriedad y minimización de F02 nombres y apellidos, F03 DNI, F04 teléfono y F05 correo. Justificar cada dato antes de exigirlo. F07 varias unidades por compra, F11 consulta privada.

- F01 invitado, F08 generación incremental, F10 asignación aleatoria automática, F12 entrega por correo, F15 reenvío, F16 Excel, F17 reporte, F18 anulación trazable.

- F06 ubicación, F09 lote tradicional LEGACY, F13 PDF, F14 ingreso QR, F19 selección manual de números por el comprador.

- F20 duplicación. Un número de sorteo representa una oportunidad de ganar. Un pase QR de ingreso físico es otra entidad y solo tendría sentido si se controla asistencia.

### G. Pagos

- G01 pago completo. G02 pagos parciales.

- G03 comprobante, G04 aprobación manual, G05 rechazo, G06 motivo, G07 corrección sin perder historial, G08 prevención de reutilización, G09 Yape, G17 métodos configurables por evento.

- G10 Plin, G11 transferencia, G12 efectivo, G13 PayCap, G14 Telegram, G15 lectura OCR, G16 validación automática. La tarjeta o pasarela de pago también se planteó como ampliación. Ninguna integración externa está contratada ni probada en este repositorio.

### H. Clientes y cuentas

- H07 participantes de sorteos. Separar persona, compra y credenciales.

- H01 registro, H02 inicio de sesión, H03 verificación de correo, H04 perfil, H05 historial, H06 recuperación. Recomendación inicial de invitado y acceso privado por enlace temporal o código verificado si las ventas del catálogo se cierran por WhatsApp. Una cuenta no implica membresía.

### I. Comunicaciones, reportes y estadísticas

- I01 correo transaccional, I03 WhatsApp con texto por publicación, I05 dashboard de sorteos, I06 ingresos confirmados por evento, I07 tickets vendidos, I08 pendientes, I09 Excel, I10 visitas a productos, I11 visitas a motos, I12 clics a WhatsApp.

- I02 campañas masivas, I04 WhatsApp automatizado mediante API. Diferenciar mensajes de servicio y publicidad, con permisos y bajas según corresponda.


## Automatizaciones del maestro

La prioridad y complejidad son estimaciones. El estado se indica arriba. No instalar servicios adicionales sin aprobar su integración.

| ID | Capacidad y comportamiento esperado | Prioridad | Complejidad |
|---|---|---|---|
| INT01 | Optimizar imágenes con Sharp, corregir orientación, comprimir, generar miniaturas y WebP o AVIF, quitar metadatos privados. Marca de agua opcional. | Alta | Baja |
| INT02 | Proponer descripción, nombre, categoría, marca, palabras clave y texto alternativo a partir de foto y datos. Edición y aprobación humana. | Media | Media |
| INT03 | Advertir coincidencias por SKU, nombre normalizado, marca e imagen. Evitar fusiones automáticas. | Alta | Media |
| INT04 | Buscar con errores de escritura, sinónimos y sugerencias de marcas o modelos usando PostgreSQL primero. | Alta | Media |
| INT05 | Filtrar repuestos por marca, modelo, versión y año con compatibilidades verificadas. Recordar la selección en el navegador si se desea. | Media | Alta |
| INT06 | Destacados manuales, automáticos o mixtos según disponibilidad, novedad, interés reciente y prioridades fijadas. | Alta | Baja |
| INT07 | Recomendar alternativas por categoría, precio y ficha, accesorios compatibles y servicios relacionados. | Media | Media |
| INT08 | Agrupar búsquedas sin resultados para detectar demanda, depurando datos personales y tráfico artificial. | Alta | Baja |
| INT09 | Reutilizar fichas técnicas verificadas por modelo y año. Conservar precio, fotos y kilometraje propios de cada publicación. | Alta | Media |
| INT10 | Programar descuentos de importe fijo o porcentaje por producto, categoría o marca. Resolver solapamientos y recuperar precio habitual. | Alta | Media |
| INT11 | Programar banners y coordinar vigencia con promociones. Retirar contenido vencido. | Alta | Baja |
| INT12 | Abrir y cerrar eventos según horario, cupo y estado. Resolver pendientes antes de congelar elegibles. | Alta | Media |
| INT13 | Generar bloques al alcanzar un umbral sin superar la capacidad comercial ni repetir números. | Alta | Media |
| INT14 | Conciliar compras con movimientos confirmados, aunque la notificación llegue antes o después. | Alta | Alta |
| INT15 | Extraer datos de comprobantes con OCR, marcar ilegibles y enviar dudas a revisión. | Media | Alta |
| INT16 | Evitar que un movimiento se aplique dos veces, incluso ante solicitudes concurrentes. | Alta | Media |
| INT17 | Emitir los números una sola vez al aprobar y reintentar la entrega por separado. | Alta | Media |
| INT18 | Reintentar operaciones transitorias con espera creciente, límite y bandeja de fallos. | Alta | Media |
| INT19 | Mostrar primero casos accionables con causa, antigüedad y acción permitida. | Alta | Media |
| INT20 | Resumen diario opcional por Telegram con horario, indicadores y pendientes, sin documentos ni comprobantes. | Alta | Baja |
| INT21 | Alertar por errores reiterados, falta de notificaciones, pagos antiguos, evento agotado o próximo a cerrar. Agrupar alertas repetidas. | Alta | Media |
| INT22 | Asistente de consulta sobre catálogo, precios, servicios y sorteos publicados. Derivar dudas a una persona. | Posterior | Alta |
| INT23 | URL legible, título, metadescripción, etiquetas sociales, sitemap, enlaces internos, datos estructurados y redirecciones. | Alta | Media |
| INT24 | Medir visitas, búsquedas y clics por publicación y periodo. Separar interés de ventas confirmadas. | Alta | Media |
| INT25 | Revisar pagos, asignaciones y entregas inconsistentes. Reparar solo casos inequívocos con auditoría. | Alta | Media |
| INT26 | Copias programadas, cifrado, retención definida y ensayos de restauración. | Alta | Media |
| INT27 | Panel para activar automatizaciones opcionales y ajustar parámetros con historial. | Alta | Media |
| INT28 | Importar Excel con plantilla, previsualización, errores por fila y detección de duplicados. | Media | Media |
| INT29 | Detectar publicaciones incompletas, antiguas o sin interés. Sugerir revisión sin alterar precios unilateralmente. | Media | Baja |
| INT30 | Recuperar trabajos interrumpidos tras reinicios, evitando repetir efectos ya confirmados. | Alta | Media |

Ver [decisiones](DECISIONS.md) y [fases](ROADMAP.md).
