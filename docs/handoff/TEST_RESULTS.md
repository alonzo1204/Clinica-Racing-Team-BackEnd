# BE-MP-16 · Resultados locales

PostgreSQL 18 efímero aislado en 127.0.0.1:55432. typecheck, ESLint, build y Prettier (fin de línea auto) correctos. Suite completa: 17 archivos y 142 pruebas aprobadas; 1 archivo con 1 prueba omitida (OCR real, sin Tesseract). Migraciones desde una base vacía, reversión a MP-15 y reaplicación correctas por la CLI; la conversión de severidades con incidentes previos se probó en la suite.

Con la concurrencia por defecto (11 procesos, unos 3 GB libres) hubo tiempos agotados de 5 s en varias suites, incluido el de identidad ya visto en MP-15. Aislada, esa prueba tarda 1,3 s; su costo es Argon2 (64 MiB). Los scripts de prueba usan ahora 3 procesos; no se aumentaron tiempos límite.

Terminación real de procesos hijos (SIGKILL): worker tras tomar un trabajo, dentro de una transacción, tras confirmar una aprobación y antes de cerrar el trabajo (sin duplicar pago ni tickets), worker detectado como caído, scheduler reiniciado sin duplicar el plan y envío Telegram interrumpido (queda UNCERTAIN). Worker original con lease perdido: LeaseLostError. El vencimiento del lease se adelanta en la base en vez de esperar 30 s.

Telegram solo con adaptador de prueba y respuestas simuladas; sin mensajes reales. Una revisión con Opus (solo lectura) no halló críticos; se corrigieron el hallazgo alto, los medios y los bajos 5, 6, 8 y 9 y parte del 7.
