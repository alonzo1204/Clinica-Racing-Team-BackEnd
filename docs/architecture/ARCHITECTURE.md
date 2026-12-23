# Arquitectura V2.2

MP-01 implementa HTTP y conectividad. El resto describe el destino de diseño. Se aprueba un monolito modular con un despliegue inicial sencillo, una base relacional y un ejecutor de tareas del mismo proyecto. Evita coordinación distribuida en pagos y emisión. Concentrar todo en una base exige acotar consultas, trabajos y conexiones.

## Límites

| Módulo | Propietario de datos y responsabilidades |
|---|---|
| Identidad | Administradores, autenticación, autorización y sesiones. Acceso denegado por defecto. |
| Negocio y contenido | Configuración pública permitida, textos de servicios, banners y galería mediante CMS. |
| Medios | Ingesta, validación, referencias, clasificación, acceso y retención. |
| Catálogos | Marcas compartidas, categorías, productos y motos. Cada catálogo decide publicación y disponibilidad. |
| Eventos | Bases, precio, cupo, fechas, premios, cierre y elegibilidad. |
| Compras y pagos | Participante, importe pactado, evidencia, movimiento recibido y decisión de validación. |
| Tickets y resultados | Reserva si procede, emisión, consulta privada, ganadores y reporte de elegibles. |
| Operaciones | Auditoría, bandeja de salida, entregas, recuperación y proyecciones de lectura. |

### Flujo entre capas

1. Adaptador HTTP versionado en /api/v1. Identificador de solicitud, límites de entrada, autenticación, validación central de parámetros, consulta y cuerpo mediante esquemas con campos permitidos. Controlador delgado, sin decisiones comerciales.
2. Caso de uso con actor y datos validados. Autorizar acción, recurso y estado incluso al invocarse desde una tarea. Casos de uso reutilizables sin req/res ni modelos ORM en respuestas.
3. Dominio aplica invariantes. El caso de uso coordinador abre una transacción y la pasa a repositorios de los módulos implicados. Sin invocaciones entre controladores ni transacciones independientes dentro de la confirmación.
4. Adaptadores resuelven PostgreSQL, reloj, medios y entregas. Integraciones solo tras aprobación. Reportes con consultas propias de lectura. El frontend consume contratos públicos, nunca tablas.
5. Registrar cambio, auditoría y tarea durable junto a la operación crítica. Solo tras el commit se comunica con el exterior. Ver [datos](DATABASE.md) y [reglas](BUSINESS_RULES.md).

### Contrato propuesto

OpenAPI como contrato revisable. Elegir una fuente de esquemas para evitar discrepancias con Zod. DTO públicos separados de administrativos. Listados paginados, orden permitido y desempate estable. Fechas con zona explícita, importes exactos y moneda. Cambios incompatibles exigen estrategia de versión. Documentar códigos antes de implementar.

Errores homogéneos con code, message, requestId y detalles de campo seguros. Distinguir 400 entrada inválida, 401 falta de autenticación, 403 permiso insuficiente, 404 recurso ausente o privado, 409 conflicto de estado o idempotencia, 429 límite y 500 fallo interno. Sin trazas, SQL ni secretos al consumidor. Registrar duración, código y referencia opaca. Autorización por acción, por ejemplo publicar catálogo, validar pago, anular ticket, consultar evidencia y exportar. Auditar cambios de permisos y operaciones críticas.

### Operación y seguridad

- Validar entorno al arrancar, sin secretos de respaldo. Separar pruebas, desarrollo y producción. Verificar conexión y compatibilidad de esquema antes de aceptar tráfico. Migrar explícitamente. Cierre ordenado de HTTP y trabajos.
- Elegir cookies de sesión con defensa CSRF o tokens con expiración y revocación según topología. Orígenes permitidos explícitos, límites por operación, protección de recuperación y permisos mínimos. El cliente Angular no decide permisos.
- Verificar tamaño, tipo real y autorización de archivos. Identificadores opacos, almacenamiento separado, derivados públicos para catálogo y comprobantes privados sin URL pública permanente. Autorizar cada lectura privada y definir borrado y retención.
- PostgreSQL para trabajos iniciales. Reclamación corta con bloqueo de filas, vencimiento, versión del intento y reintentos limitados. Separar ejecutor de HTTP lógicamente. Monitorizar retraso, errores y bloqueos. Sin microservicios, Redis ni IA. PayCap y Telegram aprobados para fases posteriores.
- Angular Standalone es la elección del repositorio hermano. Validar contrato, accesibilidad móvil y SEO antes de elegir renderizado estático, servidor o cliente. No se cambia el frontend en MP-00.

## Base IMPLEMENTED en MP-01

src/server.ts valida entorno, verifica PostgreSQL y abre HTTP. src/app.ts construye Express sin escuchar. routes/index.ts monta modules/health con sonda inyectada. shared separa errores, middleware, validación y respuesta. Zod deposita entradas validadas en res.locals.input sin mutar query de Express 5. Reserva controladores, repositorios y adaptadores para responsabilidades reales. Futuras rutas de módulo pueden incorporar controller, service, schema, model y types con un único dueño de cada regla. Sin directorios vacíos.

El contrato estático [OpenAPI](../../openapi.json) cubre los tres GET. Propuesta de listados con page y pageSize acotados, sort por campos permitidos, filtros tipados por módulo y desempate por ID. Logger técnico por plantilla de ruta, nunca URL cruda. La auditoría de negocio llegará en MP-03. El limitador en memoria es por proceso. Antes de usar cookies de autenticación implementar defensa CSRF. El timeout de readiness es 2,5 s y el de apagado 10 s.

## 6. ARQUITECTURA FUTURA DE IDENTIDAD Y OTP

Documentar esta arquitectura durante MP-01.

Su implementación comenzará en MP-02.

### 6.1. Separación de identidades

Contemplar:

- Identidad administrativa.
- Identidad de cliente.
- Identidad comercial del participante.
- Sesiones.
- Credenciales.
- Verificación de canales.

La autenticación administrativa y comercial deberá mantener fronteras claras de seguridad.

No compartir permisos administrativos con cuentas de clientes.

### 6.2. Motor centralizado de verificación

Diseñar conceptualmente:

```text
verification/
  VerificationService
  VerificationPolicy
  VerificationChallenge
  VerificationProvider
  EmailVerificationProvider
  SmsVerificationProvider
  WhatsAppVerificationProvider
```

No crear estos archivos todavía.

El motor deberá ser reutilizable y desacoplado de los proveedores externos.

Contemplar proveedores que:

- Reciben códigos generados por nuestro sistema.
- Administran directamente la generación y validación de códigos.

No forzar almacenamiento local del OTP cuando el proveedor administre todo el proceso de verificación.

### 6.3. Propósitos de verificación

Contemplar:

- ACCOUNT_ACTIVATION.
- EMAIL_VERIFICATION.
- PHONE_VERIFICATION.
- PASSWORD_RESET.
- EMAIL_CHANGE.
- PHONE_CHANGE.
- GUEST_TICKET_ACCESS.
- PURCHASE_OWNERSHIP_VERIFICATION.
- SENSITIVE_OPERATION_VERIFICATION.

Cada desafío estará vinculado a:

- Identidad o contexto.
- Propósito.
- Canal.
- Destinatario.
- Vigencia.
- Estado.

Un código generado para un propósito no podrá reutilizarse para otro.

### 6.4. Modelo conceptual

Evaluar las siguientes entidades futuras:

- Admin.
- CustomerAccount.
- Participant.
- AuthSession.
- VerificationChallenge.
- VerificationAttempt.
- SecurityEvent.

VerificationChallenge podrá contemplar:

- id.
- subjectType.
- subjectId.
- purpose.
- channel.
- destination.
- secretDigest.
- providerReference.
- status.
- attempts.
- maxAttempts.
- expiresAt.
- consumedAt.
- revokedAt.
- createdAt.
- updatedAt.

Adaptar los campos según el mecanismo de verificación local o administrado por un proveedor.

Estados preliminares:

- PENDING.
- VERIFIED.
- EXPIRED.
- REVOKED.
- LOCKED.

Separar los desafíos temporales de los estados permanentes de verificación.

Contemplar:

- emailVerifiedAt.
- phoneVerifiedAt.

No crear tablas ni migraciones de identidad durante MP-01.

### 6.5. Seguridad de OTP

Documentar como requisitos obligatorios:

- Generación criptográficamente segura.
- OTP de un solo uso.
- Consumo atómico.
- Expiración.
- Protección contra fuerza bruta.
- Protección contra enumeración de cuentas.
- Rate limiting por identidad, destinatario e IP.
- Límites de reenvío.
- Invalidación de desafíos anteriores cuando corresponda.
- Comparación segura de secretos.
- Auditoría.
- Protección de datos personales.
- Enmascaramiento de correo y teléfono.
- Prevención de reutilización.
- Prevención de ataques de concurrencia.
- Protección contra SMS pumping.
- Límites de consumo y presupuesto.
- Prohibición de registrar códigos o tokens en logs.

Para OTP generados localmente utilizar HMAC con secreto dedicado.

Para enlaces de alta entropía utilizar tokens criptográficamente seguros y almacenar únicamente su digest.

No utilizar SMS como único mecanismo de seguridad para operaciones administrativas de alto riesgo.

### 6.6. Políticas iniciales propuestas

```text
OTP_LENGTH=6
OTP_EXPIRATION_SECONDS=300
OTP_MAX_ATTEMPTS=5
OTP_RESEND_COOLDOWN_SECONDS=60
OTP_MAX_RESENDS_PER_WINDOW=3
OTP_RESEND_WINDOW_SECONDS=900
EMAIL_ACTIVATION_EXPIRATION_SECONDS=86400
PASSWORD_RESET_EXPIRATION_SECONDS=900
```

Estos valores serán evaluados e implementados en MP-02.

Los límites deberán aplicarse también de manera acumulada entre reenvíos para evitar reiniciar indefinidamente los intentos.

Los administradores no podrán deshabilitar controles mínimos de seguridad.

No incorporar estas variables como requisitos obligatorios del entorno durante MP-01.

### 6.7. SMS e internacionalización

Contemplar:

- Formato telefónico E.164.
- Normalización de números.
- Validación de números internacionales.
- Código +51 preseleccionado para Perú en el frontend.
- Restricciones geográficas configurables.
- Monitoreo de entregas cuando esté disponible.
- Monitoreo de errores.
- Límites de presupuesto.
- Protección contra envíos masivos fraudulentos.

Evaluar posteriormente:

- Twilio Verify.
- Vonage Verify.
- AWS End User Messaging.
- Infobip.
- Firebase Authentication.

No seleccionar definitivamente un proveedor sin evaluar cobertura, costos, seguridad y compatibilidad en Perú.

No contratar servicios externos.

No realizar envíos reales.

No instalar SDK de proveedores durante MP-01.

### 6.8. Canales de verificación

La configuración deberá permitir habilitar y deshabilitar canales operativos sin modificar la lógica de negocio.

Los canales sin proveedor operativo deberán permanecer deshabilitados.

SMS_OTP deberá estar disponible antes del lanzamiento de V1.

No implementar verificaciones ficticias ni mecanismos de bypass.

### Criterios de aceptación futuros de MP-02

- Expiración de OTP.
- Consumo único.
- Reenvío.
- Invalidación.
- Intentos máximos.
- Concurrencia.
- Protección contra enumeración.
- Aislamiento por propósito.
- Fallos del proveedor.
- Protección contra SMS pumping.
- Límites acumulados.
- Protección de datos sensibles.
