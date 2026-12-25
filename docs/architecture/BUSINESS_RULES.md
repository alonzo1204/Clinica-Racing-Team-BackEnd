# Reglas de negocio y límites

Las garantías de integridad aplican a cualquier opción. Los estados concretos son candidatos hasta resolver las [decisiones](../planning/DECISIONS.md).

## Publicación y catálogo

- El taller solo informa. Ninguna visita o consulta crea una orden, una cita o una moto de cliente.
- Una publicación no visible se excluye de detalle directo, búsqueda, destacados y relacionados públicos. Distinguir visibilidad de disponibilidad. Un clic a WhatsApp mide interés y no genera ingresos confirmados.
- Para promociones, resolver vigencia en servidor aun cuando falle el programador. Definir prioridad de ofertas y zona horaria. No afirmar compatibilidad sin fuente verificada.

## Sorteos

1. Evento propuesto en borrador → programado → activo → ventas cerradas → pendientes resueltos → listo → finalizado → histórico. Comprobar fechas y cupo en la escritura aunque un trabajo de cierre se retrase. No reabrir automáticamente.
2. Compra con participante, evento, cantidad entera y precio calculado por servidor. Registrar total y condiciones pactadas. Nunca confiar en importe, estado o tickets declarados por navegador. Pendiente decidir reserva, expiración y tratamiento del último cupo.
3. Un intento debe cubrir exactamente el total en su moneda. Importes inferiores, superiores, duplicados o dudosos requieren resolución sin acumular abonos. Mantener intentos corregidos. Rechazo y anulación con motivo y actor.
4. Se admiten validación manual y automática. Para automatización exigir origen y movimiento recibido verificables, destinatario, importe y correspondencia única. Una captura, coincidencia de nombre o puntuación OCR no basta. Admitir avisos anteriores o posteriores. Nunca reutilizar un movimiento.
5. Aplicar las [garantías transaccionales](DATABASE.md). Con emisión inmediata confirmar pago y números juntos. En lote persistir el derecho exacto y emitir una única vez al cierre. Si el dinero llegó sin capacidad, preservar evidencia y derivar a resolución sin sobreventa ni pérdida del aviso.
6. Independizar entrega y pago. Reenvío entrega los mismos números. Consultas privadas mediante titular autenticado o prueba temporal de acceso de invitado. Un DNI aislado no autoriza. Evitar reunir compras ajenas por coincidencia de correo o documento.
7. Cerrar ventas, resolver pendientes según bases y congelar elegibles. Un ganador debe pertenecer al mismo evento, premio y cierre. Conservar evidencia de adjudicación y cambios. Publicar únicamente los datos permitidos. Suplencias y transmisión pendientes.
8. Reportar por separado compras, movimientos aceptados, números emitidos, anulaciones y entregas. No contar dos veces reintentos. Un fallo de correo no cambia el ingreso.

## Escenarios mínimos para futuras pruebas

Dos compradores del último cupo producen como máximo una adjudicación. Repetir una aprobación no crea pagos ni números nuevos. Una notificación tardía no reabre ventas. Un usuario no accede a tickets o comprobantes ajenos. Un reinicio tras confirmar recupera la entrega sin reemitir. Un premio de otro evento se rechaza. Ver también la sección 10 del [maestro](../../PROYECTO-CLINICA-RACING-TEAM.md).

## Decisiones APPROVED V2.2

Venta comercial por WhatsApp, productos disponibles o agotados y motos nuevas y usadas. Sin checkout ni stock numérico. El participante invitado puede abrir cuenta. Vincular compras previas exige verificación de titularidad independiente de simples coincidencias de datos de contacto o DNI.

Cada evento elige INCREMENTAL_POOL por bloques o LEGACY diferido mediante estrategias intercambiables que comparten compra, pago, entrega y auditoría. PayCap aporta evidencia autenticada y nunca aprueba unilateralmente. OCR es auxiliar cuando corresponda. INTERNAL_DRAW requiere aleatoriedad criptográficamente segura, conjunto elegible congelado y trazabilidad. EXTERNAL_RESULT exige evidencia, elegibilidad y auditoría administrativa. Reglas finales en MP-13.

## Política administrativa inicial MP-02

- owner se crea una vez por CLI y conserva las doce capacidades. Sin autoasignación ni concesión de owner por API. Las cuentas nuevas comienzan como operator con catalog.manage. auditor puede leer cuentas, roles y eventos. Denegar por defecto. Cambios de rol o estado revocan sesiones y desafíos. Las sesiones propias no autorizan operaciones sobre las de terceros.
- Cambio y recuperación de contraseña invalidan todas las sesiones y desafíos. Recuperación solo por EMAIL_LINK a correo previamente verificado y con proveedor habilitado. Solicitud pública genérica incluso si la dirección no existe. Los canales se verifican por separado. SMS por sí solo no restablece acceso administrativo.
- OTP de seis cifras aleatorias, HMAC contextual. Enlace de 32 bytes aleatorios con digest. Vigencia cinco minutos. Un solo consumo transaccional. Máximo cinco intentos acumulados en ventana de 15 minutos por sujeto o destinatario, incluso tras reenvíos. Separación de 60 s, hasta cuatro solicitudes totales por sujeto o destino y diez por IP en 15 minutos. Veinte fallos por IP en la misma ventana. SMS_DAILY_LIMIT limita solicitudes globales en 24 h, cero por defecto. Es una cuota de mensajes y no sustituye presupuesto monetario del proveedor.
- Límites HTTP por IP en 15 minutos para login 8, refresh 30, recuperación 6, verificación 12 y cambio de contraseña 5. La entrega aceptada no equivale a entregada. Los estados y fallos no se exponen en respuestas públicas.

## MP-04 · Reglas editoriales

- DRAFT → PUBLISHED → DRAFT. Ambos permiten archivo lógico terminal. Publicación efectiva exige estado PUBLISHED, ausencia de archivo, inicio alcanzado, fin no alcanzado y medio principal público disponible si aplica. Sin inicio explícito se usa el instante de publicación. Una fecha vencida puede permanecer registrada como PUBLISHED sin ser visible. Un detalle oculto responde 404. Retirar una URL de la lista autorizada oculta el CTA sin impedir retirar el contenido.
- Servicio requiere primary de propósito service para publicar. Precio referencial exacto como cadena decimal de dos cifras con FIXED o FROM, ausente con CONSULT. Moneda provisional de APP_CURRENCY. Proyecto exige cover de propósito gallery. Etapas BEFORE, AFTER, PROCESS o RESULT para portada y adicionales. Marca y modelo son texto. Ambos aceptan additional ordenadas.
- Banner requiere desktop de propósito banner y admite mobile. Ubicaciones HOME_HERO, HOME_SECONDARY, SERVICES, PRODUCTS, MOTORCYCLES y RAFFLES. Sección institucional con clave estable HOME_INTRO, ABOUT_US, WHY_CHOOSE_US, WORKSHOP_INTRO, CONTACT_INTRO o FAQ. Imagen section opcional de propósito branding, service, gallery o banner. El slot og sirve para Open Graph y respeta los mismos propósitos por recurso. Los opcionales no disponibles se omiten.
- Límite de 24 imágenes por entrada. Orden por prioridad descendente, orden ascendente y UUID. Home incluye configuración pública, hasta ocho banners de las dos posiciones HOME, seis servicios y seis proyectos destacados y hasta seis secciones. No publica datos de propietarios de motos. Corresponde al editor revisar también los textos y fotografías antes de publicar.

## MP-05 · Visibilidad y contacto

La publicación exige imagen principal pública disponible de propósito product, marca activa de producto y rama completa activa. Las categorías y sus imágenes SEO usan product y los logos branding. Una rama desactivada oculta sus productos hasta reactivación. El archivo es lógico y conserva referencias. Una marca en uso queda protegida. La ventana incluye publishAt y excluye unpublishAt. OUT_OF_STOCK puede mantenerse publicado. El contacto solo genera un enlace WhatsApp con mensaje, nombre, SKU y URL opcional.

FIXED exige un importe positivo como cadena con dos decimales. CONSULT requiere precio nulo. Ordenar por precio deja las consultas al final y los límites de precio las excluyen. SKU interno único en mayúsculas. UPC de 12 y EAN de 8 o 13 dígitos se validan y comparan con relleno a 14 dígitos. MPN y OEM se distinguen por tipo, fabricante, código normalizado y contexto. El archivo conserva las claves únicas. No hay existencias numéricas, pedidos, pagos ni medición de ventas.

## MP-06 · Ofertas individuales

NEW y USED identifican condición. AVAILABLE, SOLD y UNAVAILABLE son estados comerciales independientes de DRAFT, PUBLISHED y ARCHIVED. Una unidad vendida o no disponible conserva su visibilidad si está publicada y devuelve whatsappUrl nulo. Solo AVAILABLE con teléfono configurado ofrece contacto. Se requiere modelo activo, fabricante válido, portada disponible y ventana vigente con inicio inclusivo y fin exclusivo. Desactivar o archivar un modelo oculta todas sus unidades. Los filtros de año se refieren a modelYear. Los filtros de kilometraje y cilindrada excluyen datos desconocidos. Precio FIXED positivo con dos decimales o CONSULT con importe nulo.

Unidades canónicas en cc, kW, Nm, RPM, kg, mm, litros, km y kWh. Ausencia de un atributo significa desconocido. Cero y falso son explícitos. No se infiere mantenimiento, garantía ni autonomía. documentationStatus solo admite un estado comercial. Prohibido cargar identificadores vehiculares, documentos, datos personales o comprobantes. Revisar manualmente fotos y textos antes de subirlos. Los validadores rechazan campos fuera de contrato y algunos patrones sensibles, pero no detectan todos los datos personales ni inspeccionan el contenido visual.

## MP-07 · Reglas comerciales

- INT03 distingue CONFIRMED por SKU o identificador con unicidad aplicable y PROBABLE por nombre, marca con similitud, imagen o referencia compartida. No bloquea ni fusiona. INT04 no implica compatibilidad técnica.
- INT10 aplica una campaña vigente publicada desde el inicio inclusivo hasta el final exclusivo. Importe fijo en igual moneda o porcentaje estrictamente entre 0 y 100. Ahorro redondeado al céntimo en PostgreSQL. Se rechazan descuentos individuales inválidos. CONSULT y las ofertas donde el ahorro sea cero o alcance el precio quedan excluidas. Los precios habituales permanecen intactos. El listado público de campañas muestra las aplicadas a ofertas visibles.
- INT11 exige que banner y promoción estén vigentes. El vínculo en borrador o archivado también oculta el banner. Desvincular mediante bannerId nulo antes de archivar si se desea reutilizarlo.
- INT06 e INT07 muestran únicamente ofertas disponibles y visibles. Los relacionados son opcionales y excluyen la unidad consultada. No hay personalización ni cambios automáticos de featured.
- INT08 solo considera la primera página sin resultados de una búsqueda completa. El vocabulario cerrado descarta términos desconocidos y cadenas con números, enlaces o signos. INT24 separa vistas, búsquedas y clics. La comparación usa de 1 a 90 días UTC incluyendo hoy y el periodo inmediatamente anterior de igual tamaño. Las cifras proceden de eventos declarados y pueden incluir bots. No representan transacciones financieras.

## MP-08 · Reglas de sorteos

- E01–E04 y E17 cubren alta, edición, archivo lógico, publicación independiente e historial administrativo. E05 y E06 exigen código y slug estables, publicación anterior o igual a apertura, apertura anterior a cierre y sorteo igual o posterior al cierre.
- E07 y E08 requieren precio positivo y capacidad entera positiva. Los límites de numeración son inclusivos. INCREMENTAL_POOL exige bloque positivo de hasta la capacidad y umbral desde cero hasta menos del bloque. LEGACY excluye esos parámetros. No se genera numeración.
- E09–E15 cubren portada, galería, descripción, bases versionadas, simultaneidad, premios propios y cuenta regresiva por fechas. E18 admite enlace HTTPS. Revisar manualmente medios y textos para excluir documentos y datos personales antes de cargarlos. Las bases estructuradas son texto plano, sin HTML. Se requiere aprobación legal y comercial previa al lanzamiento.
- E16 queda pendiente de métricas reales. E19 y la adjudicación de E20 corresponden a MP-13. Se registra INTERNAL_DRAW para selección segura sobre elegibles congelados o EXTERNAL_RESULT para resultado externo con evidencia. E21 queda fuera de esta fase. No se aplican promociones del catálogo a tickets.

### INT12 · Estado y elegibilidad

El flujo parte de DRAFT. Publicar y programar habilita la visibilidad desde publishAt inclusive. SCHEDULED requiere open explícito. OPEN admite pausa y PAUSED admite reanudación sin cambiar el plazo. La ventana incluye opensAt y excluye closesAt. Al vencer, SCHEDULED, OPEN y PAUSED se muestran como SALES_CLOSED aunque state no esté actualizado. El comando close persiste el cierre. Solo un OPEN visible y vigente es elegible en MP-08. Los cerrados publicados siguen visibles. Se excluyen borradores, cancelados, ocultos y archivados.

Se permite cancelar DRAFT, SCHEDULED, OPEN o PAUSED sin actividad comercial. En esta etapa no existen compras. Cierre y cancelación no permiten reapertura. Solo se archivan borradores, cerrados o cancelados. RECONCILING, READY_TO_DRAW y COMPLETED están reservados. Un reintento inmediato del mismo comando con su versión original o resultante devuelve el evento sin una segunda transición. Otro comando con versión obsoleta produce conflicto.

## MP-09 · Reglas de participación

- F01, F02–F05, F07, F11, F18 y H01–H07 cubren invitados, cuentas, participantes, varias unidades, historial privado y cancelación trazable. Se propone pedir nombres, apellidos, país y correo. El evento puede añadir teléfono internacional y documento. Se valida formato de DNI y CE para Perú o pasaporte. Ningún formato demuestra identidad legal. F06 se omite por minimización.
- La política por evento exige mínimo, máximo, duración, límite activo y RELEASE_UNPAID. La reserva termina al primero entre cierre y vencimiento. Se cuentan reservas por cuenta o correo normalizado y por documento cuando se proporciona. Las coincidencias limitan cupos sin transferir titularidad. Cualquier compra histórica bloquea cancelar o archivar el evento. La cancelación de una compra se admite únicamente en pendiente de pago o rechazo vigente.
- G01 y G03 exigen el total exacto y un original privado por intento. G05–G07 permiten revisión y rechazo motivado, con corrección solo mientras sigue vigente la reserva. UNDER_REVIEW retiene capacidad aunque venza el plazo. Una decisión explícita de rechazo después de vencer da lugar a EXPIRED. G08 protege la referencia de archivo, la unicidad del intento y el checksum. La detección de una misma evidencia recargada y conciliación quedan para MP-11.
- G09–G11 y G17 admiten como propuestas YAPE, PLIN, BANK_TRANSFER y OTHER_MANUAL. El administrador solo debe cargar datos comerciales de cobro. Nunca registrar PIN, contraseñas o secretos bancarios. Un intento no acredita ingresos. G02, F19 y F20 quedan excluidos. G04 y la aprobación quedan reservados. Sin pasarela, PayCap, OCR ni envío de tickets.

## MP-10 · Motor de tickets

F07–F10, F17 e INT13. El modo y ticketWidth se congelan al publicar o salir de borrador. Ancho propuesto entre los dígitos de numberTo y 20, por defecto el mínimo. El código no autentica ni decide ganadores. Sin elección manual F19, duplicación, anulación ni reciclado. Capacidad restante descuenta reservas vigentes y compromisos. Materializados incluye disponibles y asignados. Emitidos coincide con asignados. Ninguna métrica representa ingresos.

## MP-11 · Validación de pagos y conciliación

G01, G03–G08, G17. El importe completo decimal y la moneda deben coincidir. El administrador verifica el extracto o portal financiero e indica identificadores externos de evidencia, nunca claves ni datos personales. Una imagen o un nombre no bastan. La referencia se compara en mayúsculas conservando puntuación, por canal y destino histórico recortado en mayúsculas. Se exige también el mismo método y el instante exacto declarado, desde aceptación hasta envío, anterior a expiración y cierre. Es una política conservadora pendiente de validación comercial.

INT16. Identificador externo único dentro de fuente. Igual registro devuelve su UUID y diferencias generan conflicto. Consumo previo o checksum ya aprobado implica DUPLICATE. Otros movimientos de la misma referencia y destino o recibos repetidos y referencias activas en competencia producen AMBIGUOUS. Cambiar el archivo no prueba otro pago. Desde BE-MP-18 un movimiento manual no consumido puede anularse con permiso, motivo y nota; no se borra, deja de contar para conciliación y no puede volver a usarse. No hay suma de abonos ni recuperación de reservas. Rechazo motivado y corrección conservan MP-09.

INT19. Se abre un caso por movimiento aún sin compra. Los desajustes quedan por movimiento, compra, intento y motivo. Prioridad alta primero y luego antigüedad. Asumir la revisión con CLAIM y resolver como responsable. Escalar para devolución solo registra la derivación. La resolución no libera un pago ni emite tickets. Una reserva UNDER_REVIEW protegida admite revisión tras cerrar ventas, incluso en conciliación, si la operación fue oportuna. Desde READY_TO_DRAW se bloquea. Tardíos, liberaciones y falta de cupo conservan evidencia.

El resumen separa importes aceptados por moneda de intentos pendientes. Los contadores globales incluyen movimientos aún sin compra. Los contadores del evento usan vínculos de casos y las ventas usan aprobaciones únicas.

## MP-12 · Acceso privado y notificaciones

Los códigos de compra y ticket no autentican. No se atribuye titularidad por coincidencia de datos. La verificación del invitado no crea cuenta ni altera el correo o teléfono verificados. El acceso a números exige confirmación de pago y asignación real. El saldo LEGACY es la diferencia entre unidades autorizadas y emitidas. Los avisos de derecho y de emisión son distintos. Las plantillas v1 usan el nombre comercial configurado y texto escapado. El correo de compra solo remite a la consulta privada. El reenvío no cambia el pago y admite una solicitud nueva por compra cada cinco minutos. El estado privado refleja la entrega más reciente o el evento pendiente. Los desafíos se mantienen en el motor de verificación y no se reenvían desde la cola administrativa.

## MP-13 · Reglas activas

SALES_CLOSED → RECONCILING → READY_TO_DRAW → COMPLETED. Se exige motivo y versión. Las reservas activas, revisiones abiertas, pagos inconsistentes o casos sin resolver relacionados por compra o por coincidencia de referencia, canal y destino bloquean emisión comercial LEGACY y congelación. No se congelan conjuntos vacíos, con derechos incompletos o sobre capacidad. La emisión conserva las condiciones de MP-11. Los casos sin correspondencia identificable siguen en la cola financiera global.

Se respeta draw_at. INTERNAL_DRAW exige un premio activo único mientras no haya política de múltiples victorias. EXTERNAL_RESULT conserva una evidencia por premio con referencia y fuente HTTPS, sin adjudicar ni publicar. No hay regla de correspondencia aprobada. No se asigna un número alternativo, no se reabre un sorteo ni se ejecutan devoluciones.

## Automatizaciones (MP-14)

Se respetan pausas y estados terminales. No se liberan reservas con evidencia, no se aprueban pagos, no se adjudican ganadores, no hay devoluciones ni corrección automática de inconsistencias. La emisión LEGACY solo se solicita manualmente con cierre conciliado y autorización; no admite reintento del trabajo. Las incidencias se deduplican por tipo y referencia para MP-16.

## MP-15 · Conciliación asistida

- El OCR produce candidatos. Nunca prueba un pago ni habilita una aprobación; solo añade dudas (importe o referencia distintos, campos contradictorios, comprobante idéntico o parecido).
- Cuatro capas contra duplicados: identificador de evento del proveedor, transacción financiera única (movimiento, referencia por canal y destino, comprobante aprobado), SHA-256 exacto de la evidencia y hash perceptual. El parecido solo envía a revisión.
- Aprobación automática únicamente con evidencia autenticada de un proveedor aprobado, a través del mismo servicio transaccional de MP-11. Hoy solo proveedores sintéticos en pruebas. Se mantiene la coincidencia exacta de fecha y hora, importe y moneda.
- Resultados: VERIFIED_MATCH, REVIEW_REQUIRED, NO_MATCH, AMBIGUOUS y DUPLICATE. Un aviso sin evidencia se vuelve a evaluar. INVALID, PROVIDER_UNAVAILABLE y UNCERTAIN quedan reservados; la incertidumbre del proveedor se registra en el aviso y requiere un operador.
- La aprobación automática exige además que la evidencia del intento ya haya sido revisada (huellas calculadas) y sea legible.

## BE-MP-17 · Ajustes de conciliación (2026-12-24)

- El comprobante rechazado de una compra puede presentarse otra vez para esa misma compra. En cualquier otra compra sigue siendo ambiguo.
- La coincidencia de fecha y hora admite una tolerancia configurada, 0 por defecto, solo en decisiones manuales. No mueve el cierre del sorteo ni el vencimiento de la reserva.
- Dos movimientos con la misma referencia, importe, moneda y hora son AMBIGUOUS aunque difieran canal o destino.
- El identificador externo es único por proveedor o, en registros manuales, por canal.
- La anulación auditada de movimientos no consumidos se añadió en BE-MP-18.
