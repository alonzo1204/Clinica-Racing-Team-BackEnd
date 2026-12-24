# MP-14 · Motor persistente de automatizaciones

Rama mp-14/persistent-automation-engine publicada. Fases A a H completas. Fase I detenida: falta crear el PR (no hay GitHub CLI en el equipo). Próxima acción exacta: abrir el PR hacia main, esperar CI del PR, squash, verificar CI de main, sincronizar; después npm run db:backup, npm run db:migrate, npm run db:seed:catalog, npm run db:seed:demo y npm run db:catalog:status en clinica_racing_team_dev. La base permanente sigue en 12 migraciones y sin cambios. Existe un respaldo verificado en CRT-Backups.

[Implementación](LATEST_IMPLEMENTATION.md) · [Pruebas](TEST_RESULTS.md) · [Pendientes](PENDING_REVIEW.md)
