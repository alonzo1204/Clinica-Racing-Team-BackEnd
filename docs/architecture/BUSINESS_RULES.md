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
