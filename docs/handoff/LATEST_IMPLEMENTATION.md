# BE-MP-16 · Operación y recuperación

Motor de MP-14 ampliado con latidos, incidentes por fallo definitivo o incierto y supervisión; módulo operations (métricas, salud, Telegram, recuperación); severidades y ciclo de vida de incidentes; migración 202612240003; contratos OpenAPI. Variables nuevas: TELEGRAM_ENABLED, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_IDS, TELEGRAM_MIN_SEVERITY. Sin dependencias nuevas ni frontend. Cambio de contrato: la severidad de /admin/automation/incidents usa los cuatro niveles nuevos.
