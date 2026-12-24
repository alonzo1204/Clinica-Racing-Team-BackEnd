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
13. Aplicar el cierre automático autorizado para macroprompts según el protocolo de este archivo. Otros cambios requieren autorización para publicarse.
14. Nunca declarar exitosa una prueba sin haberla ejecutado. Separar comprobaciones documentales, pruebas omitidas, bloqueos y resultados observados.

Conservar identificadores funcionales. Registrar cambios de alcance con fecha, fuente e impacto. Priorizar la instrucción vigente del usuario sobre hipótesis anteriores. Mantener HTTP, negocio y persistencia separados. Revisar [arquitectura](docs/architecture/ARCHITECTURE.md) antes de cambiar contratos o límites de módulos.

## Continuidad desde MP-01

Priorizar el alcance V2.2 de docs/planning sobre las propuestas históricas. Mantener el monolito modular, reutilizar la lógica existente y evitar duplicación. No usar secretos reales en desarrollo asistido. No crear migraciones destructivas sin autorización. No introducir dependencias innecesarias. Actualizar siempre CURRENT_STATUS, LATEST_IMPLEMENTATION, TEST_RESULTS y PENDING_REVIEW al cerrar la etapa.

## Identidad desde MP-02

No admitir adaptadores simulados fuera de pruebas. No incluir secretos de sesión ni pruebas de verificación en logs, auditoría o parámetros de URL. Mantener verificación de origen y protección CSRF al añadir escrituras. Validar cambios de identidad contra un clúster aislado con soporte de concurrencia.

## Cierre automático de macroprompts

El propietario autoriza a Codex a ejecutar este flujo al finalizar cada macroprompt de alonzo1204/Clinica-Racing-Team-BackEnd. Una instrucción explícita de la sesión que limite commit, push o merge prevalece. No iniciar otra fase.

1. Verificar repositorio, rama, estado y base remota. Trabajar en una rama dedicada mp-NN/descripcion desde main actualizado. Conservar cambios ajenos y excluirlos del PR.
2. Actualizar documentación y los cuatro archivos de handoff. Ejecutar typecheck, lint, format:check, build y pruebas con PostgreSQL aislado para código. Para cambios exclusivamente documentales comprobar el diff y los documentos afectados. Registrar resultados reales.
3. Preparar solo rutas de la fase. Revisar el diff preparado, archivos sensibles y secretos. Ejecutar git diff --cached --check. Si hay conflictos, secretos, pruebas fallidas o cambios inseparables, resolver dentro del alcance o detener la publicación e informar.
4. Crear commit Conventional Commits, subir solo la rama y abrir o actualizar un único PR hacia main con cambios y pruebas. Nunca usar force push, subir directamente a main ni omitir protecciones.
5. Esperar GitHub Actions del PR y del push para el último SHA. Corregir fallos relacionados en la misma rama y verificar de nuevo. Sin evidencia de CI satisfactoria, con revisiones pendientes obligatorias o con conflictos, dejar el PR abierto e informar. Si cambia la base, validar la nueva integración antes de fusionar.
6. Con CI satisfactoria y requisitos del repositorio cumplidos, fusionar automáticamente mediante squash comprobando el SHA esperado del PR. Verificar la CI del commit resultante en main y sincronizar la copia local mediante fast-forward si está limpia. Informar enlace al PR, SHA, resultados y cualquier bloqueo. No desplegar.

## Permanent Development Database

Por autorización del propietario en MP-13, en cada macroprompt futuro:

1. Mantener migraciones acumulativas. No editar las publicadas.
2. Probar exclusivamente en PostgreSQL aislado con assertTestTarget, jamás en desarrollo. Conservar .env y separar .env.test.
3. Completar revisión, PR, squash y CI final de main según el protocolo anterior.
4. Verificar identidad de la base permanente clinica_racing_team_dev, rol crt_dev, esquema public, UTF-8 y servidor local. Detener la aplicación de cambios si hay ambigüedad.
5. Antes de cambios estructurales crear y comprobar un respaldo local con node scripts/backup-dev.mjs. No restaurar automáticamente.
6. Aplicar únicamente las migraciones pendientes mediante Umzug en desarrollo.
7. Ejecutar solo seeds incrementales autorizados. Nunca ejecutar demos en producción.
8. Comprobar integridad y conservar datos y ediciones anteriores. Sin operaciones destructivas ni recreación de bases.
9. Informar migraciones y cantidades reales, incluyendo omisiones o bloqueos. Mantener fuera de Git dumps, secretos y datos personales. No desplegar.
