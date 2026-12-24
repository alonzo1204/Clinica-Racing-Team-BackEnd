# Revisión tras BE-MP-16

- Telegram: requiere bot, chats y autorización expresa del propietario; sin mensajes reales todavía.
- Si scheduler y worker caen a la vez no hay aviso: falta vigilancia externa. Las alertas dependen de al menos un proceso vivo.
- Incidentes de caída o proveedor no se resuelven solos; se recuerdan una vez al día si siguen abiertos.
- Correo y SMS sin contrato de salud: UNKNOWN o NOT_CONFIGURED.
- OCR real sin evaluar: instalar Tesseract 5 con idioma spa (ver README).
- PayCap en STANDBY: contrato escrito de Grupo GOLIN y autorización.
- Pendientes de MP-15 sin cambios: tolerancia de fecha y hora, proveedor en la unicidad de transacciones, source de avisos reales.
- Proteger main en GitHub. Sin despliegue ni inicio de BE-MP-17.
