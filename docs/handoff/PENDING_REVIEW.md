# Revisión tras MP-15

- PayCap: solicitar a Grupo GOLIN contrato escrito (API o webhooks firmados, sandbox, tratamiento de datos, costos). Activarlo exige además autorización expresa.
- Instalar Tesseract con español y evaluarlo con comprobantes sintéticos o autorizados antes de confiar en la extracción.
- Antes de un proveedor real: definir tolerancia de fecha y hora, incluir el proveedor en la unicidad de transacciones (hoy dos proveedores con el mismo identificador van a revisión) y permitir operar avisos con source propio; hoy solo TEST_FEED, rechazado fuera de pruebas.
- Aviso previo a la evidencia con varios medios activos de igual destino queda en revisión y requiere reintento.
- Las cuatro automatizaciones nacen deshabilitadas. Sin pruebas de caída real de proceso.
- Proteger main en GitHub. Sin despliegue ni MP-16.
