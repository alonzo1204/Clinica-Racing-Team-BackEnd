# Clínica Racing Team · Reglas de trabajo

1. Leer primero [CURRENT_STATUS](docs/handoff/CURRENT_STATUS.md) y la fila del macroprompt activo en [ROADMAP](docs/planning/ROADMAP.md), junto con la instrucción actual del usuario.
2. Abrir solo documentos y archivos relevantes al cambio. Consultar [alcance](docs/planning/PROJECT_SCOPE.md) y [decisiones](docs/planning/DECISIONS.md) según el caso. JL System es referencia de solo lectura. Evitar analizarlo de nuevo si la documentación basta. No copiar datos, configuraciones privadas ni scripts históricos.
3. Limitar cambios al módulo y alcance autorizados. Conservar el trabajo existente. Una propuesta o posición en el roadmap no autoriza implementarla.
4. Evitar refactorizaciones ajenas al objetivo.
5. Justificar dependencias, alternativas, compatibilidad y costo. Microservicios, Redis, IA, proveedores e infraestructura externa requieren aprobación expresa.
6. Para cambios de aplicación ejecutar pruebas específicas del módulo. Para documentación validar referencias, cobertura y coherencia sin ejecutar la aplicación.
7. Añadir y ejecutar integración aislada si cambian permisos, cobros, cupos, emisión, cierre, archivos privados o recuperación. Probar concurrencia y reintentos cuando correspondan.
8. Nunca conectar pruebas a producción. Verificar el destino aislado antes de migrar o escribir. Si es ambiguo, detener esa operación.
9. Usar datos sintéticos y credenciales ficticias en pruebas.
10. Excluir secretos, documentos, tokens, comprobantes y datos personales de registros, informes y ejemplos. Auditar con referencias internas mínimas.
11. Actualizar los cuatro archivos de docs/handoff en cada entrega. Registrar estado, cambios, verificaciones efectivamente ejecutadas, límites y decisiones pendientes.
12. Detenerse al finalizar el macroprompt autorizado. No avanzar automáticamente.
13. No hacer commit ni push sin autorización.
14. Nunca declarar exitosa una prueba sin haberla ejecutado. Separar comprobaciones documentales, pruebas omitidas, bloqueos y resultados observados.

Conservar identificadores funcionales. Registrar cambios de alcance con fecha, fuente e impacto. Priorizar la instrucción vigente del usuario sobre hipótesis anteriores. Mantener HTTP, negocio y persistencia separados. Revisar [arquitectura](docs/architecture/ARCHITECTURE.md) antes de cambiar contratos o límites de módulos.

## Continuidad desde MP-01

Priorizar el alcance V2.2 de docs/planning sobre las propuestas históricas. Mantener el monolito modular, reutilizar la lógica existente y evitar duplicación. No usar secretos reales en desarrollo asistido. No crear migraciones destructivas sin autorización. No introducir dependencias innecesarias. Actualizar siempre CURRENT_STATUS, LATEST_IMPLEMENTATION, TEST_RESULTS y PENDING_REVIEW al cerrar la etapa.

## Identidad desde MP-02

No admitir adaptadores simulados fuera de pruebas. No incluir secretos de sesión ni pruebas de verificación en logs, auditoría o parámetros de URL. Mantener verificación de origen y protección CSRF al añadir escrituras. Validar cambios de identidad contra un clúster aislado con soporte de concurrencia.
