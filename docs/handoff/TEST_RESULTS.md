# MP-11 · Verificación local

PostgreSQL 18 temporal con datos sintéticos. Cinco grupos específicos de MP-11 aprobados. Se verificaron permisos, concurrencia entre revisores y vía automática aislada, reintentos, importes, moneda, destino, comprobantes y referencias, congelación, reservas, capacidad y límites. Un fallo provocado en la inserción de tickets revirtió la confirmación sin perder el movimiento. Probados derechos LEGACY, eventos y métricas.

Suite consolidada de 102 pruebas en 13 archivos aprobada. Typecheck, lint, formato con detección de fin de línea, build y referencias OpenAPI correctos. Diez migraciones desde cero sin pendientes. Reversión vacía y reaplicación de MP-11 sobre MP-10 verificadas. Reversión bloqueada con historial. Sin comunicaciones ni pagos reales.


La CI inicial rechazó la fuente simulada por comparar el puerto interno de Docker con el publicado. Se identifica ahora la conexión creada tras assertTestTarget y se verifican también entorno, base y usuario en ejecución. Consultar las comprobaciones del último SHA del PR.
