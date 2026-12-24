# MP-15 · Resultados locales

PostgreSQL 18 efímero aislado en 127.0.0.1:55432. typecheck, ESLint, build y Prettier (fin de línea auto, src y tests) correctos. Suite completa: 15 archivos, 127 pruebas aprobadas tras la revisión. En una ejecución intermedia falló una prueba de identidad por tiempo agotado (5 s) bajo carga; aislada y en la repetición completa pasó.

Cubierto: firma inválida y expirada, repetición y reutilización de identificadores, PayCap en standby sin llamadas externas, aviso duplicado, referencia compartida, importe y moneda distintos, compra vencida, evidencia sin revisar, copia recomprimida, OCR sin pago, resultado incierto y reintento, lease vencido, carrera manual y automática, caída simulada tras confirmar (borrando la explicación, no matando el proceso), permisos y migración reversible. El OCR usa textos sintéticos: Tesseract no está instalado y no se ejecutó reconocimiento real. Sin proveedores reales ni pruebas contra desarrollo. CI del PR #11 y de main (972c276) satisfactoria.

Revisión financiera con Opus: sin hallazgos críticos ni altos; corregidos los medios y bajos reportados salvo el residual de PENDING_REVIEW.
