# Alcance MP-00

Fuente de detalle e historia — [documento maestro](../../PROYECTO-CLINICA-RACING-TEAM.md), secciones 2 a 5, y encargo MP-00. La planificación vigente sustituye la secuencia preliminar del maestro. El catálogo conserva su numeración V2. La clasificación de alcance se distingue del estado de entrega.

| Estado | Significado |
|---|---|
| Confirmado | Requisito del producto o principio exigido. Su desarrollo requiere autorización de la fase. |
| Propuesto | Recomendación aún sin aprobación. |
| Pendiente de decisión | Alternativas abiertas o regla que necesita definición. |
| Excluido | Fuera de alcance aunque exista en JL. |
| Implementado | Cambio material realizado en el repositorio con evidencia de entrega. |
| Verificado | Resultado comprobado para un alcance explícito y registrado en TEST_RESULTS. |

**Ejecución actual.** Ninguna función A–I o INT está implementada ni verificada. Solo se entrega planificación documental. La aprobación de un módulo no habilita automáticamente todas sus opciones.

**Confirmado por MP-00.** Taller exclusivamente publicitario, catálogos de productos y motos, eventos, participantes, compras completas, tickets, gestión de premios y resultados, reportes, seguridad y auditoría. Automatización progresiva. La arquitectura debe admitir permisos granulares. El contenido exacto de los roles y el CMS comercial requieren decisión. E14 identifica la gestión de premios ahora confirmada, aunque el mecanismo de publicación y selección sigue abierto.

**Excluido.** Órdenes de reparación, mecánicos, historial de mantenimiento, citas operativas y demás registros del taller, pagos parciales o abonos, membresías, suscripciones, inscripción automática por plan y duplicación de tickets. Tampoco desarrollar funciones no aprobadas. La deduplicación de pagos sí es una protección obligatoria.

## Inventario funcional

### A. Administración

- Confirmado — A07 auditoría de operaciones sensibles.

- Propuesto — A01 login administrativo, A02 JWT, A03 gestión y desactivación de administradores, A05 cambio de contraseña, A06 recuperación segura, A08 dashboard, A09 configuración del negocio.

- Pendiente de decisión — A04 matriz concreta de roles y permisos. Para un solo operador puede bastar propietario. Si hay equipo, separar administrador, editor de catálogo, validador de pagos y, solo con entradas, operador de acceso. No se requiere rol de mecánico.

### B. Inicio y taller

- Confirmado — B01 inicio, B03 información del taller, B04 presentación de servicios.

- Propuesto — B02 banners programables, B05 imágenes, B06 galería de trabajos con permiso de publicación, B08 horarios, B09 mapa, B10 WhatsApp, B11 redes, B14 promociones.

- Pendiente de decisión — B07 videos, B12 testimonios, B13 preguntas frecuentes. Definir si el contenido será fijo o administrable.

### C. Productos

- Confirmado — C01 alta, C02 edición, C03 baja o archivo, C04 visibilidad, C05 catálogo público.

- Propuesto — C06 categorías, C08 marcas, C09 galería ordenada con portada, C10 precio, C11 oferta, C12 destacados, C13 descripción y especificaciones, C14 búsqueda, C15 filtros de categoría, marca y precio, C18 disponible o agotado, C20 WhatsApp, C24 relacionados.

- Pendiente de decisión — C07 subcategorías, C16 SKU, C17 compatibilidad por moto, C19 stock numérico, C21 carrito, C22 venta en línea, C23 variantes por talla, color o medida.

### D. Motocicletas en venta

- Confirmado — D01 alta, D02 edición, D03 baja o archivo, D04 visibilidad, D05 catálogo público.

- Propuesto — D08 marcas, D09 modelos, D10 fotografías, D11 ficha técnica, D12 precio, D13 oferta, D14 destacados, D15 búsqueda y filtros, D16 disponible, reservada o vendida, D17 WhatsApp, D21 relacionadas.

- Pendiente de decisión — D06 nuevas, D07 usadas o ambas, D18 video, D19 financiamiento informativo externo, D20 comparador. Definir si habrá solicitudes de cotización o reservas en línea.

### E. Eventos y sorteos

- Confirmado — E01 alta, E02 edición, E03 baja o archivo, E04 activación, E06 fechas, E07 precio unitario, E08 cantidad, E09 portada, E11 descripción, E14 gestión de premios.

- Propuesto — E05 código único, E10 galería, E12 bases versionadas, E13 eventos simultáneos, E15 cuenta regresiva, E16 porcentaje vendido, E17 histórico, E18 enlace de transmisión, E19 publicación de ganadores. La gestión de resultados está confirmada.

- Pendiente de decisión — E20 selección interna o carga manual de resultados externos, E21 descuentos por volumen sin duplicación. Confirmar venta directa de tickets o si interesan sorteos promocionales por consumo, gratuitos o mixtos. No incorporar esas modalidades por defecto.

### F. Participantes y tickets

- Confirmado — inscripción de participantes, compra de tickets y consulta. Pendiente de decisión sobre obligatoriedad y minimización de F02 nombres y apellidos, F03 DNI, F04 teléfono y F05 correo. Justificar cada dato antes de exigirlo. Confirmado — F07 varias unidades por compra, F11 consulta privada.

- Propuesto — F01 invitado, F08 generación incremental, F10 asignación aleatoria automática, F12 entrega por correo, F15 reenvío, F16 Excel, F17 reporte, F18 anulación trazable.

- Pendiente de decisión — F06 ubicación, F09 lote tradicional LEGACY, F13 PDF, F14 ingreso QR, F19 selección manual de números por el comprador.

- Excluido — F20 duplicación. Un número de sorteo representa una oportunidad de ganar. Un pase QR de ingreso físico es otra entidad y solo tendría sentido si se controla asistencia.

### G. Pagos

- Confirmado — G01 pago completo. Excluido — G02 pagos parciales.

- Propuesto — G03 comprobante, G04 aprobación manual, G05 rechazo, G06 motivo, G07 corrección sin perder historial, G08 prevención de reutilización, G09 Yape, G17 métodos configurables por evento.

- Pendiente de decisión — G10 Plin, G11 transferencia, G12 efectivo, G13 PayCap, G14 Telegram, G15 lectura OCR, G16 validación automática. La tarjeta o pasarela de pago también se planteó como ampliación. Ninguna integración externa está contratada ni probada en este repositorio.

### H. Clientes y cuentas

- Confirmado — H07 participantes de sorteos. Separar persona, compra y credenciales.

- Pendiente de decisión — H01 registro, H02 inicio de sesión, H03 verificación de correo, H04 perfil, H05 historial, H06 recuperación. Recomendación inicial de invitado y acceso privado por enlace temporal o código verificado si las ventas del catálogo se cierran por WhatsApp. Una cuenta no implica membresía.

### I. Comunicaciones, reportes y estadísticas

- Propuesto — I01 correo transaccional, I03 WhatsApp con texto por publicación, I05 dashboard de sorteos, I06 ingresos confirmados por evento, I07 tickets vendidos, I08 pendientes, I09 Excel, I10 visitas a productos, I11 visitas a motos, I12 clics a WhatsApp.

- Pendiente de decisión — I02 campañas masivas, I04 WhatsApp automatizado mediante API. Diferenciar mensajes de servicio y publicidad, con permisos y bajas según corresponda.

## Automatización

Todas las filas siguientes tienen estado **Propuesto**. Las columnas de prioridad y complejidad reproducen estimaciones del maestro. No autorizan despliegue, integraciones o compra de servicios. OCR, IA y proveedores externos requieren decisión explícita. Las protecciones de integridad se exigen incluso sin activar automatizaciones opcionales.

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
