# Clínica Racing Team — Alcance, decisiones y guía de continuidad

Versión 1 · 23 de diciembre de 2026 · Etapa de definición funcional, previa a implementación

## 1. Cómo retomar el proyecto en otra sesión

Puedes pegar esta instrucción en el nuevo chat junto con el archivo.

> Lee PROYECTO-CLINICA-RACING-TEAM.md completo. Trabajaremos en el backend de Clínica Racing Team. Comprueba primero la carpeta y el estado de Git. Respeta las decisiones confirmadas y exclusiones. Usa JL System solo como referencia. Continúa la selección de funcionalidades por identificador, resuelve primero las decisiones del apartado 12 que afectan al modelo de datos y actualiza el documento con mis respuestas. Antes de programar, presenta el alcance de la primera entrega, las entidades y los flujos resultantes. No interpretes las recomendaciones como aprobaciones.

| Recurso | Ubicación en este equipo |
|---|---|
| Backend nuevo, destino del trabajo | C:\Users\Alonzo\Desktop\Clinica Racing Team\Clinica-Racing-Team-BackEnd |
| Frontend nuevo, proyecto hermano | C:\Users\Alonzo\Desktop\Clinica Racing Team\Clinica-Racing-Team-FrontEnd |
| Backend anterior, solo referencia | C:\Users\Alonzo\Desktop\JL System\JLSystem-Back |
| Análisis anterior, si está disponible localmente | ANALISIS-JL.md y RUTAS-JL.md en el backend anterior |

Al preparar este documento, el backend nuevo estaba en main con .gitignore y .gitattributes. Aún no se habían creado aplicación, dependencias, base de datos, pruebas ni despliegue. El frontend solo se identificó por carpeta. No asumir que hay una conexión entre los repositorios. Los dos informes anteriores eran archivos locales sin seguimiento en Git. Esta guía reúne el contexto necesario para avanzar incluso si esos informes faltan.

## 2. Qué quiere el propietario del proyecto

La web promocionará un taller de motocicletas y sus servicios. También permitirá gestionar dos catálogos comerciales, uno de productos y otro de motos en venta, y operar eventos de sorteo. Se busca que el administrador dedique su tiempo a publicar, configurar campañas y resolver excepciones. El usuario quiere evaluar mejoras inteligentes y autonomía sin asumir que todas requieren IA o proveedores de pago.

### Decisiones confirmadas

- Proyecto independiente. Mantener JL System intacto como referencia funcional.
- Taller exclusivamente publicitario. Puede mostrar servicios, imágenes e información de contacto. Un contenido publicitario editable es distinto de una reparación realizada.
- Dos catálogos funcionales de venta, productos y motocicletas. Falta definir cómo se concreta cada venta.
- Sorteos funcionales con eventos, participaciones, pagos completos y tickets. Quedan por elegir los mecanismos de pago, entrega, numeración y selección de ganadores.
- Priorizar autogestión, automatización y reducción de tareas repetitivas. La selección se hará por funcionalidades.
- Hasta ahora no se aprobó un stack definitivo, un presupuesto, un proveedor, una fecha de lanzamiento ni una lista cerrada de la primera versión.

### Exclusiones vigentes

| Fuera de alcance | Consecuencias para el diseño |
|---|---|
| Operación interna del taller | Sin registro de reparaciones, motos de clientes, diagnósticos, órdenes de trabajo, presupuestos de reparación, mano de obra, repuestos consumidos, asignación de mecánicos, kilometraje, historial de mantenimiento, fotos vinculadas a órdenes, seguimiento, entregas, garantías ni recordatorios. No desarrollar agenda operativa de citas. Una galería promocional sí es posible. |
| Pagos parciales | Sin abonos, acumulación por DNI, cuotas internas ni saldos para completar una compra. Definir qué hacer con importes incorrectos sin acumularlos. |
| Membresías y suscripciones | Sin planes, cobros recurrentes, renovación, cancelación de membresías, inscripción automática, sorteos para suscriptores, datos históricos ni beneficios de suscripción. |
| Duplicación de tickets por ahora | Sin multiplicadores, compras de bonificación, límites ni historial de duplicaciones. La prevención de pagos o números repetidos sigue siendo necesaria. |

Los descuentos comerciales son una propuesta independiente. Nunca convertir una promoción en tickets duplicados por defecto. Una posible participación por consumo requeriría decisión expresa y una fuente verificable del consumo.

## 3. Experiencia propuesta

**Sitio público.** Inicio con banners y llamadas a la acción, taller y servicios, galería, productos, motos, sorteos activos y finalizados, consulta de tickets, ganadores, contacto y páginas informativas. Priorizar móvil, navegación por teclado, imágenes ligeras y enlaces compartibles.

**Panel administrativo.** Resumen y pendientes, contenido web, productos, motos, sorteos, pagos, premios, participantes, reportes, automatizaciones, usuarios y configuración. Ocultar módulos que no se contraten. No mostrar secciones vacías de taller operativo o membresías.

**Recorrido de venta sugerido.** El visitante busca, filtra, compara y abre un detalle. El botón de WhatsApp prepara un mensaje con el nombre, código y enlace de la publicación. El visitante decide enviarlo. Un clic mide intención, no demuestra conversación ni venta. Si se elige pago en línea harán falta pedidos, disponibilidad, entrega y gestión de cancelaciones.

**Recorrido de sorteo sugerido.** Ver bases y premios → elegir cantidad → declarar datos mínimos → registrar pago completo → confirmar movimiento o revisar → asignar números → entregar y permitir consulta privada → cerrar ventas → resolver pendientes → registrar y publicar resultados autorizados.

## 4. Lista maestra de funcionalidades

Se conservan los identificadores de la lista V2, que reemplazó la numeración de los primeros borradores. En esta lista se agrupan por estado. **Base** identifica el alcance funcional acordado. **Propuesta** indica una recomendación pendiente de ratificación. **Elegir** señala alternativas o ampliaciones abiertas. **Excluir** recoge decisiones negativas. La presencia de un campo concreto en la lista no lo convierte en obligatorio.

### A. Administración

- Propuesta — A01 login administrativo, A02 JWT, A03 gestión y desactivación de administradores, A05 cambio de contraseña, A06 recuperación segura, A07 auditoría, A08 dashboard, A09 configuración del negocio.
- Elegir — A04 roles y permisos. Para un solo operador puede bastar propietario. Si hay equipo, separar administrador, editor de catálogo, validador de pagos y, solo con entradas, operador de acceso. No se requiere rol de mecánico.

### B. Inicio y taller

- Base — B01 inicio, B03 información del taller, B04 presentación de servicios.
- Propuesta — B02 banners programables, B05 imágenes, B06 galería de trabajos con permiso de publicación, B08 horarios, B09 mapa, B10 WhatsApp, B11 redes, B14 promociones.
- Elegir — B07 videos, B12 testimonios, B13 preguntas frecuentes. Definir si el contenido será fijo o administrable.
- Ejemplos de servicios por validar con el negocio — mantenimiento preventivo y correctivo, motores, diagnóstico electrónico, aceites, instalación de accesorios, electricidad y personalización. Cada ficha podría contener título, foto, descripción, precio referencial opcional y botón de contacto.

### C. Productos

- Base — C01 alta, C02 edición, C03 baja o archivo, C04 visibilidad, C05 catálogo público.
- Propuesta — C06 categorías, C08 marcas, C09 galería ordenada con portada, C10 precio, C11 oferta, C12 destacados, C13 descripción y especificaciones, C14 búsqueda, C15 filtros de categoría, marca y precio, C18 disponible o agotado, C20 WhatsApp, C24 relacionados.
- Elegir — C07 subcategorías, C16 SKU, C17 compatibilidad por moto, C19 stock numérico, C21 carrito, C22 venta en línea, C23 variantes por talla, color o medida.
- Ejemplos de categorías — repuestos de frenos, filtros, baterías, bujías, cadenas, lubricantes, refrigerantes, accesorios, cascos, indumentaria, llantas y herramientas. Son ejemplos, no inventario real.

### D. Motocicletas en venta

- Base — D01 alta, D02 edición, D03 baja o archivo, D04 visibilidad, D05 catálogo público.
- Propuesta — D08 marcas, D09 modelos, D10 fotografías, D11 ficha técnica, D12 precio, D13 oferta, D14 destacados, D15 búsqueda y filtros, D16 disponible, reservada o vendida, D17 WhatsApp, D21 relacionadas.
- Elegir — D06 nuevas, D07 usadas o ambas, D18 video, D19 financiamiento informativo externo, D20 comparador. Definir si habrá solicitudes de cotización o reservas en línea.
- Ficha sugerida — marca, modelo, versión, año, estado, cilindrada, color, kilometraje, transmisión, combustible, garantía comercial, precio y disponibilidad. Separar datos del modelo de los datos de la unidad. Una ficha de venta nunca representa la moto de un cliente del taller.

### E. Eventos y sorteos

- Base — E01 alta, E02 edición, E03 baja o archivo, E04 activación, E06 fechas, E07 precio unitario, E08 cantidad, E09 portada, E11 descripción.
- Propuesta — E05 código único, E10 galería, E12 bases versionadas, E13 eventos simultáneos, E14 uno o varios premios, E15 cuenta regresiva, E16 porcentaje vendido, E17 histórico, E18 enlace de transmisión, E19 publicación de ganadores.
- Elegir — E20 selección interna o carga manual de resultados externos, E21 descuentos por volumen sin duplicación. Confirmar venta directa de tickets o si interesan sorteos promocionales por consumo, gratuitos o mixtos. No incorporar esas modalidades por defecto.
- Antes de publicar un sorteo real, validar requisitos aplicables según jurisdicción, modalidad, permisos, elegibilidad, tratamiento de datos y difusión de resultados. No se ha realizado una revisión legal.

### F. Participantes y tickets

- Base — inscripción de participantes, compra de tickets y consulta. Se habían contemplado F02 nombres y apellidos, F03 DNI, F04 teléfono y F05 correo. Justificar cada dato antes de exigirlo. F07 varias unidades por compra, F11 consulta privada.
- Propuesta — F01 invitado, F08 generación incremental, F10 asignación aleatoria automática, F12 entrega por correo, F15 reenvío, F16 Excel, F17 reporte, F18 anulación trazable.
- Elegir — F06 ubicación, F09 lote tradicional LEGACY, F13 PDF, F14 ingreso QR, F19 selección manual de números por el comprador.
- Excluir — F20 duplicación. Un número de sorteo representa una oportunidad de ganar. Un pase QR de ingreso físico es otra entidad y solo tendría sentido si se controla asistencia.

### G. Pagos

- Base — G01 pago completo. Excluir G02 pagos parciales.
- Propuesta — G03 comprobante, G04 aprobación manual, G05 rechazo, G06 motivo, G07 corrección sin perder historial, G08 prevención de reutilización, G09 Yape, G17 métodos configurables por evento.
- Elegir — G10 Plin, G11 transferencia, G12 efectivo, G13 PayCap, G14 Telegram, G15 lectura OCR, G16 validación automática. La tarjeta o pasarela de pago también se planteó como ampliación. Ninguna integración externa está contratada ni probada en este repositorio.

### H. Clientes y cuentas

- Base — H07 participantes de sorteos. Separar persona, compra y credenciales.
- Elegir en conjunto — H01 registro, H02 inicio de sesión, H03 verificación de correo, H04 perfil, H05 historial, H06 recuperación. Recomendación inicial de invitado y acceso privado por enlace temporal o código verificado si las ventas del catálogo se cierran por WhatsApp. Una cuenta no implica membresía.

### I. Comunicaciones, reportes y estadísticas

- Propuesta — I01 correo transaccional, I03 WhatsApp con texto por publicación, I05 dashboard de sorteos, I06 ingresos confirmados por evento, I07 tickets vendidos, I08 pendientes, I09 Excel, I10 visitas a productos, I11 visitas a motos, I12 clics a WhatsApp.
- Elegir — I02 campañas masivas, I04 WhatsApp automatizado mediante API. Diferenciar mensajes de servicio y publicidad, con permisos y bajas según corresponda.
- Ampliaciones anteriores sin aprobar — proveedores, movimientos de almacén, costos, márgenes, caja, punto de venta, pedidos, comprobantes electrónicos, comisiones, referidos, cupones y múltiples empresas. Mantener fuera de la primera estimación hasta confirmar su necesidad.

## 5. Catálogo de 30 mejoras inteligentes

Todas son propuestas. Las prioridades y complejidades son estimaciones iniciales. Elegir por ID. Empezar con reglas deterministas y datos confiables. IA generativa opcional para redactar o conversar, con revisión y límites de gasto.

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

### Detalles complementarios de IA y autonomía

La propuesta anterior IA01–IA08 se conserva dentro de INT02, INT03, INT23 e INT28. Incluía descripciones, categorías, reconocimiento orientativo de marcas, títulos, términos SEO, duplicados, sugerencias técnicas e importación masiva. No inventar compatibilidad mecánica, especificaciones, disponibilidad, garantía ni precio. El asistente solo consultaría información pública. No otorgarle permisos de aprobación de pagos o acceso a datos privados.

El centro de automatizaciones permitiría configurar métodos por evento, umbrales, reintentos, destinatarios, indicadores de destacados, horarios y días para revisar publicaciones. Ejemplos ilustrativos de la conversación fueron un resumen a las 21:00, tres reintentos, diez minutos de espera y revisión a treinta días. Ninguno es un valor aprobado. Mantener siempre activas las restricciones de unicidad, propiedad de datos y límites de venta.

Cada tarea debería registrar inicio, fin, resultado, causa, intentos y referencia de operación. Permitir pausa, reintento seguro y revisión administrativa. En un fallo del proveedor conservar los registros pendientes. Para limpiar archivos temporales, excluir evidencia de pagos y documentos sujetos a retención.

## 6. Reglas delicadas de sorteos y pagos

### Estados propuestos

| Entidad | Transiciones principales |
|---|---|
| Evento | Borrador → programado → activo → ventas cerradas → pendientes resueltos → listo para sorteo → finalizado → histórico |
| Compra | Pendiente → confirmada o rechazada → posible corrección, anulación o devolución trazable |
| Validación del pago | Recibido → esperando movimiento → confirmado, ambiguo, duplicado o ilegible → revisión cuando corresponda |
| Número | Disponible → reservado si aplica → asignado → anulado según las bases |
| Entrega | Pendiente → enviada o fallida → reintento controlado |
| Moto en venta | Borrador → publicada → reservada o vendida → archivada |

No confundir visibilidad, disponibilidad, validación, entrega y elegibilidad. El servidor valida plazos y cupos en cada operación aunque un trabajo programado falle. Definir zona horaria comercial, moneda y reglas de redondeo. America/Lima y PEN son hipótesis razonables por el contexto, pendientes de confirmación.

### Cómo procesar una compra

1. El servidor verifica evento abierto, cantidad entera, límites y precio vigente. Guarda importe esperado y reglas aplicadas. Usar céntimos enteros o decimal exacto. Nunca delegar el total, el estado aprobado ni el número de tickets al navegador.
2. Registrar la compra y el comprobante con acceso privado. Un segundo envío de la misma solicitud no debe duplicar la compra. Un pago menor o mayor al esperado requiere tratamiento explícito. Sin saldos ni suma de abonos.
3. Para aprobación manual, registrar operador, hora y motivo. Si hay automatización, verificar origen, importe, moneda, destinatario, identificador de operación, fecha y demás evidencia disponible. Un nombre parecido o una foto legible no bastan.
4. Si la notificación llega primero, guardarla sin consumir. Si llega segundo, reintentar la asociación. Una coincidencia única y fiable puede aprobarse solo si está habilitada. Ninguna coincidencia espera o pasa a revisión. Varias coincidencias, duplicados o conflicto de datos quedan bloqueados para revisión. Un movimiento confirmado solo financia una compra en el flujo propuesto.
5. Dentro de una transacción, bloquear recursos pertinentes, verificar cupo y unicidad, confirmar la compra y asignar números en el modo inmediato. Guardar una tarea de entrega persistente en la misma operación. En modo diferido, registrar el derecho pendiente de emisión.
6. Tras confirmar la transacción, enviar correo. Ante fallo, reintentar únicamente la entrega. El destinatario debe estar verificado para acceder a participaciones agrupadas. Permitir consulta privada incluso al comprador invitado.
7. Al cerrar ventas, resolver operaciones iniciadas antes del corte según las bases. Guardar lista de elegibles con versión, fecha y responsable. Registrar premio, ganador, suplentes si existen, evidencia y entrega. Publicar solo información autorizada.

### Elección de numeración

| Modalidad | Cuándo sirve | Decisiones necesarias |
|---|---|---|
| INCREMENTAL_POOL, recomendada si se entrega al aprobar | Crear bloques de números y asignar entre disponibles | Formato, aleatoriedad, tamaño, umbral, expansión manual o automática y límite firme |
| LEGACY | Emitir todos los números juntos al cierre | Pagos tardíos, comunicación previa y protección contra repetir el lote |
| Selección por comprador | Si la elección del número forma parte de la experiencia | Reserva temporal, vencimiento, concurrencia y tratamiento de pagos tardíos |

Ejemplo conversado de capacidad incremental, sin valor contractual. Con máximo de 10 000, bloque de 2 000 y umbral de 200, quedar con 150 disponibles puede disparar una ampliación. El último bloque solo debe completar el límite. Distinguir números generados, reservados, asignados, anulados y disponibles. Antes de cobrar, definir si se reserva capacidad y qué hacer si llega un pago cuando ya se agotó el evento. Nunca confirmar una venta excedente automáticamente.

## 7. Información útil para el propietario

- Bandeja prioritaria con pagos dudosos, posibles duplicados, tickets pendientes, correos fallidos y tareas bloqueadas. Cada fila indica motivo, antigüedad y siguiente acción.
- Resumen de operaciones automáticas realizadas y cuántas requirieron corrección humana.
- Por evento, importes confirmados, anulaciones o devoluciones, cantidad vendida, capacidad disponible, compras pendientes y participantes únicos con definición acordada.
- Por catálogo, visitas, búsquedas sin resultados, clics en WhatsApp, publicaciones desactualizadas y artículos más consultados. Definir periodo, deduplicación y denominador de cada tasa.
- Informe diario y alertas inmediatas opcionales. Un fallo de Telegram no revierte una venta. Sin datos personales en mensajes de grupo ni secretos en registros.
- Contenido para buscadores con rutas estables como /productos/aceite-motul-7100, /motos/yamaha-fz, /servicios/mantenimiento y /sorteos/nombre-del-evento. Evaluar renderizado en servidor o páginas estáticas. Excluir información privada y paneles de la indexación.

## 8. Arquitectura propuesta, pendiente de aprobación

Monolito modular con API REST y procesos en segundo plano cuando el volumen y la fiabilidad lo justifiquen. Sitio público y panel administrativo consumen la misma API con permisos diferentes. No se ha decidido framework de frontend.

| Capa | Alternativa discutida |
|---|---|
| Aplicación | Node.js, TypeScript y Express |
| Persistencia | PostgreSQL con Sequelize y migraciones versionadas. Una base inicial, decidir aislamiento de notificaciones al integrar pagos. |
| Contratos | Zod, OpenAPI o Swagger, manejo central de errores, filtros, paginación y ordenamiento |
| Archivos | Almacenamiento de objetos o equivalente. Separar medios públicos de comprobantes privados. Sharp para imágenes, ExcelJS para exportar, PDFKit y QRCode opcionales. |
| Procesos | Tareas persistentes en PostgreSQL o BullMQ y Redis cuando se necesiten. Programación, reintentos, deduplicación y recuperación. |
| Comunicaciones | Nodemailer o proveedor transaccional, Telegram y WhatsApp API opcionales |
| Lectura e IA | Tesseract.js como candidato OCR. IA externa solo tras decidir privacidad, costo, exactitud y límites. |
| Operación | Pino para registros, Vitest y Supertest para pruebas, Docker como opción de despliegue, monitoreo y copias verificadas |

Organización inicial sugerida, crear solo los módulos seleccionados.

```text
src/
  config/               variables validadas
  database/             conexión, migraciones y datos iniciales
  shared/               errores, permisos, archivos y utilidades
  modules/
    auth/ admins/ settings/ content/ media/
    brands/ categories/ products/ motorcycles/
    events/ participants/ purchases/ payments/ tickets/
    prizes/ winners/ notifications/ reports/ audit/
  jobs/                 procesos programados y consumidores de tareas
  app.ts                configuración de Express para pruebas
  server.ts             arranque y apagado controlado
```

Dentro de cada módulo separar rutas, validación, controlador HTTP, servicio de negocio, modelo, consultas y pruebas. Mantener reglas comunes en un lugar. No hacer que un controlador invoque a otro para ejecutar una operación crítica.

### Veinte entidades preliminares de la conversación

| Grupo | Modelos candidatos |
|---|---|
| Administración | Admin, BusinessSettings, AuditLog |
| Taller publicitario | Banner, Service, Gallery |
| Catálogos | Brand, Category, Product, ProductImage, Motorcycle, MotorcycleImage |
| Sorteos | Event, Prize, Participant, Purchase, Payment, PaymentMethod, RaffleTicket, Winner |

Relaciones sugeridas. Una marca puede tener productos y motos. Cada publicación tiene varias imágenes. Un evento tiene premios y compras. Una persona puede realizar varias compras en distintos eventos. Cada compra pertenece a un evento y un participante. Puede tener intentos de pago corregidos, con un solo pago completo aceptado. Cada número pertenece a un evento y, al asignarse, a una compra. Cada ganador debe referenciar un premio y una participación elegible del mismo evento.

Extensiones condicionadas a decisiones — cuentas de cliente, permisos, tipos o versiones de motos, compatibilidades, promociones, pedidos, stock, notificaciones de pago, entregas, trabajos pendientes, reservas, analítica o pases físicos. No crear las veinte tablas de forma automática. Revisar si imágenes y archivos pueden compartir una entidad de medios.

## 9. Qué aprovechar y qué corregir de JL System

La revisión anterior fue estática. No se ejecutaron pagos, servidores, bases productivas ni envíos reales. El backend de referencia usaba JavaScript, Express 4, PostgreSQL con dos conexiones y Sequelize. Tenía 22 migraciones, 101 rutas de negocio en 13 módulos y una bienvenida adicional. El inventario completo de rutas vive en el proyecto anterior.

| Módulo anterior | Rutas | Uso para el nuevo sistema |
|---|---:|---|
| Auth | 1 | Login administrativo con bcrypt y JWT. Mejorar permisos. |
| Eventos | 9 | Configuración, listado público, disponibilidad, resumen y Excel. Eliminar modalidades de suscriptor. |
| Users | 8 | En JL User era una participación o compra. Separar identidad, compra y pago. |
| Raffle numbers | 8 | Generación, bloques, disponibilidad, consulta y exportación. Revisar transacciones e índices únicos por evento y número o secuencia. |
| Clients | 17 | Client era la cuenta. Registro, verificación, perfil, recuperación e historial solo si se aprueban. |
| Planes y suscripciones | 7 + 12 | Descartados, incluida inscripción automática y duplicación. |
| Entry passes | 12 | Pases SVG o PDF y canje con bloqueo solo si hay ingreso presencial. |
| Notificaciones | 3 | PayCap, prevención de duplicados, pendientes y avisos de Telegram. No equivalen a conciliación automática. |
| Campañas | 5 | Correos agrupados, progreso, pausa, reanudación y cancelación. Reconsiderar permisos y destinatarios. |
| Productos, vehículos y marcas | 7 + 9 + 3 | Aprovechar idea de publicación y filtros. Reemplazar tipo fijo JLO y marcas en JSON por datos gestionables. |

Archivos útiles del repositorio anterior — app.js, middleware/auth.js, controllers/event.controller.js, controllers/user.controller.js, controllers/raffleNumber.controller.js, controllers/paymentNotification.controller.js, models/RaffleNumber.js, services/OcrService.js y workers/OcrWorker.js. No copiar el entorno, hojas de cálculo, datos reales, secretos ni scripts de corrección específicos de eventos.

### Hallazgos que condicionan la réplica

- Los controladores de tickets, compras y suscripciones eran muy extensos. Centralizar reglas en servicios que se puedan probar de forma aislada.
- Existían rutas de campañas sin protección en Express. Exigir permisos específicos y auditar cualquier envío masivo.
- Verificar el rol no basta para saber si el recurso pertenece al cliente. Comprobar titularidad al consultar o editar y evitar consultas públicas basadas solo en DNI. No agrupar números de varias compras para enviarlos a direcciones no verificadas.
- Exigir secretos al arrancar, sin valores JWT conocidos por defecto. Recuperación mediante enlace temporal de un uso, sin cambiar la clave antes de completar el proceso. Limitar intentos y validar campos admitidos.
- En productos existía una selección especial por tipo 7 sin el mismo filtro de estado del listado general. Aplicar visibilidad consistente en listados, búsquedas, sugerencias y detalle directo.
- Conservar la separación entre confirmar la transacción y enviar correos. Evitar depender de scripts manuales de reparación.
- En el OCR previo, findNotification y updateUser lanzaban errores de implementación pendiente. No se observó arranque de OcrWorker desde app.js. No tratarlo como una integración terminada.
- No se identificó una ruta para elegir ganadores en JL. Una exportación de elegibles no selecciona un ganador.
- No había pruebas automatizadas configuradas. El servidor escuchaba antes de completar sincronizaciones. Preferir migraciones, validación de dependencias y señal de disponibilidad.
- Configurar dominios, credenciales, proveedores y reglas comerciales por entorno. Excluir datos sensibles de Git, logs y analítica. Verificar tipos, tamaño, acceso y retención de archivos. Tratar reportes y comprobantes como privados.

## 10. Criterios de aceptación propuestos

| Escenario | Resultado que debería verificarse |
|---|---|
| Servicio del taller | El visitante ve información y contacto. No se crea ninguna orden o historial de reparación. |
| Producto o moto archivados | Desaparecen de catálogo, sugerencias y detalle público, conservando referencias históricas. |
| Oferta vencida | Precio y banner reflejan la vigencia incluso después de reiniciar el servidor. |
| Compatibilidad no documentada | No se garantiza compatibilidad. Se ofrece consultar. |
| Pago insuficiente | No se emiten tickets ni se acumula un saldo. |
| Dos compras por el último cupo | Nunca se confirma más capacidad de la autorizada. El caso excedente queda identificado. |
| Misma operación enviada dos veces | Una sola aplicación del movimiento y una sola emisión de tickets. |
| Notificación antes o después del comprobante | Mismo resultado conciliado si existe evidencia única y válida. |
| Caída del correo | La compra permanece confirmada. Se reintenta entrega sin emitir otros números. |
| Reinicio a mitad de un trabajo | Se recupera el pendiente sin repetir asignaciones ni alterar cobros. |
| Evento cerrado | Se rechazan compras nuevas y se aplica la política de pendientes aprobada. |
| Dos compradores distintos | Ninguno puede consultar tickets, comprobantes o datos privados del otro. |
| Cierre y ganadores | El ganador pertenece al conjunto elegible del evento y queda registro auditable. |
| Restauración | En entorno aislado se pueden recuperar datos desde una copia y comprobar integridad. |

Probar también permisos administrativos, validación de entradas, migraciones desde cero, zona horaria, carga de archivos, filtros y exportaciones. Ejecutar pruebas de concurrencia con PostgreSQL aislado y simuladores para servicios externos. Estos son criterios futuros, no resultados de pruebas realizadas.

## 11. Orden sugerido de implementación

1. Acordar alcance, datos mínimos, proveedores y presupuesto. Definir criterios de aceptación y registrar decisiones.
2. Crear base técnica, configuración, autenticación administrativa, permisos, migraciones, pruebas y manejo de errores.
3. Implementar contenidos del taller, medios, banners y datos comerciales.
4. Implementar productos, motos, marcas, categorías, visibilidad, filtros y contacto. Añadir SEO e indicadores básicos.
5. Entregar un sorteo completo de ejemplo con pago manual, asignación única, consulta privada, correo reintentable, reporte y cierre. Acordar el procedimiento de ganadores antes de operar.
6. Incorporar panel de atención, alertas, tareas programadas, monitoreo, auditoría, recuperación y copias verificadas. Las protecciones críticas deben acompañar a cada módulo desde que se implementa.
7. Activar integraciones seleccionadas. Evaluar conciliación en paralelo con revisión humana antes de automatizar aprobaciones. Medir errores, excepciones, tiempo y costo.
8. Evaluar IA, compatibilidades avanzadas, campañas y comercio electrónico según demanda. Ninguna etapa incluye gestión operativa de reparaciones o membresías.

## 12. Preguntas para la siguiente sesión

Estas son las doce decisiones de la última ronda. La columna derecha contiene sugerencias, no respuestas del usuario. Las mejoras INT01–INT30 se priorizarán aparte. Empezar por 1–7 porque afectan al modelo y a los flujos principales.

| N.º | Opciones por resolver | Sugerencia inicial |
|---|---|---|
| 1 | Productos — A WhatsApp, B carrito y pago en línea | A para lanzar rápido |
| 2 | Motos — A WhatsApp, B reserva en línea | A |
| 3 | Motos — A nuevas, B usadas, C ambas | C si el negocio vende ambas |
| 4 | Clientes — A invitados sin cuenta, B cuentas | A con acceso privado |
| 5 | Inventario — A disponible o agotado, B stock numérico | A si la venta es externa |
| 6 | Tickets — A incremental, B lote tradicional, C ambas | A si se entregan al aprobar |
| 7 | Validación — A manual, B manual y automática | A para el piloto y B como objetivo condicionado a evidencia fiable |
| 8 | PayCap y Telegram — A conservar, B descartar | Evaluar por separado, incluso si se elige A |
| 9 | Entrada QR presencial — A conservar, B descartar | B salvo control de asistencia |
| 10 | Campañas masivas — A conservar, B descartar | B inicialmente, mantener correo individual |
| 11 | Servicios publicitarios — A fijos, B administrables | B |
| 12 | Ganadores — A publicar resultado manual, B selección interna | A inicialmente |

Otros pendientes antes de producción — confirmar nombre público, logo, teléfonos, dirección, horarios, moneda, zona horaria, canales de pago, datos personales imprescindibles, reglas de elegibilidad, límites, reservas, anulaciones y devoluciones, adjudicación y publicación de premios, manejo de pagos tardíos, almacenamiento, dominios, frontend, proveedor de correo, copias y revisión normativa. Evaluar privacidad, términos, libro de reclamaciones y comunicaciones comerciales conforme al negocio y jurisdicción, sin asumir que una lista genérica cubre las obligaciones.

## 13. Cómo mantener vigente este documento

Registrar cada cambio con fecha, ID, decisión y consecuencia. Conservar los identificadores aunque se retire una función. Al iniciar otra sesión revisar cambios del repositorio, distinguir lo implementado de lo planificado y actualizar el estado. Si una nueva instrucción del usuario modifica esta guía, registrar la nueva decisión y su alcance.

| Fecha | Asunto | Decisión del usuario |
|---|---|---|
| 2026-12-23 | Proyecto | Comenzar en Clinica-Racing-Team-BackEnd y conservar JL System como referencia. |
| 2026-12-23 | Negocio | Promocionar el taller, operar catálogos de productos y motos, y gestionar sorteos. |
| 2026-12-23 | Exclusiones | Sin operaciones de reparación, abonos, membresías, suscripciones ni duplicación de tickets por ahora. |
| 2026-12-23 | Autonomía | Evaluar mejoras de gestión autónoma. La lista de automatizaciones sigue abierta. |
