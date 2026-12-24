# BE-MP-17 · Línea base de rendimiento

No es una prueba de carga ni define objetivos. Fecha: 2026-12-24.

## Condiciones

Equipo local Windows 11, Node 24.19, PostgreSQL 18.4 efímero en el mismo equipo. API en proceso, pool de 2 conexiones (perfil de pruebas; producción usa 10), 25 peticiones secuenciales por ruta, sin concurrencia.

Datos sintéticos sobre una copia desechable: 5.010 productos, 1.998 motocicletas, 20.000 clientes y compras, 40.000 tickets, 20.000 movimientos, 98.000 trabajos, 106.377 auditorías. Un solo sorteo, sin imágenes, intentos ni aprobaciones.

## Latencia HTTP (ms)

| Ruta | p50 | p95 |
|---|---|---|
| Productos públicos, página 1 / 100 | 16 / 16 | 20 / 25 |
| Productos con texto / marca y precio | 17 / 17 | 20 / 20 |
| Motocicletas públicas | 17 | 26 |
| Sorteos públicos | 16 | 21 |
| Búsqueda | 19 | 41 |
| Compras administrativas | 31 | 45 |
| Clientes / movimientos | 16 / 16 | 20 / 23 |
| Resumen financiero del sorteo | 17 | 21 |
| Resumen operativo | 63 | 186 |
| Incidentes / trabajos / auditoría | 16 | 21 |

Detección de integridad del worker: 61 a 126 ms por ciclo.

## Ajuste aplicado

El listado de trabajos sin filtros medía p50 71 ms y p95 105 ms (consulta de 150 ms). Con `automation_job_recent` queda en 16 y 21 ms.

## BE-MP-18

Con 100.000 trabajos sintéticos, la consulta de último éxito y fallo por automatización del resumen operativo pasó de 408 ms a 2 ms al forzar el índice compuesto existente. Se descartó un índice nuevo para la cola: no aportaba nada. El agregado de las últimas 24 horas midió entre 95 y 173 ms. No se hizo prueba de carga.

## Observaciones

El resumen operativo agrega todo el historial de trabajos (consulta de 155 a 162 ms) y crecerá sin retención. La consulta de compras confirmadas sin respaldo recorre la tabla completa (37 a 83 ms con 20.000). No se midió concurrencia, compatibilidad de motocicletas, lectura de tickets ni conciliación con candidatos. La prueba MP10 asigna 2.000 tickets en unos 375 ms.
