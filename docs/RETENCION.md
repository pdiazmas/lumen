# Plazos de conservación y borrado (SEC-32)

Cada dato se guarda solo mientras sirve para lo que se recogió. El servidor borra lo caducado cada
hora (la lista está en `apps/server/src/main.ts`) y borrar la cuenta lo borra todo en cascada en cada base: identidad,
mensajería, Social, Citas, soporte, moderación y accesos del personal (`purgeAccount` de cada módulo). El borrado es real: se quitan
las filas y los archivos, no se marcan como borrados.

| Dato                                               | Plazo                                                                                                                                       | Dónde se aplica                                           |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Cuenta, perfil y ajustes                           | Hasta que la persona borra la cuenta                                                                                                        | `PrivacyService.deleteAccount` y `purgeAccount`           |
| Códigos de un solo uso                             | 1 día tras caducar (cuentan para el límite de intentos)                                                                                     | `RetentionService` de identidad                           |
| Retos de passkey y entradas a medias               | Al caducar (minutos)                                                                                                                        | `RetentionService` de identidad                           |
| Tokens de sesión                                   | Al caducar (15 minutos el de acceso, 30 días el de refresco, 7 días si ya se usó)                                                           | `RetentionService` de identidad                           |
| Sesiones cerradas (historial de dispositivos)      | 90 días                                                                                                                                     | `RetentionService` de identidad                           |
| Mensajes cifrados sin recoger                      | Hasta que el dispositivo los recoge, como mucho 30 días                                                                                     | `MessageService.purgeUndelivered`                         |
| Adjuntos cifrados de chats                         | 30 días                                                                                                                                     | `AttachmentService.purgeExpired`                          |
| Salas de llamada                                   | 24 horas                                                                                                                                    | `CallService.purgeExpired`                                |
| Copia cifrada de los chats                         | Hasta que se sustituye por otra o se borra la cuenta                                                                                        | `BackupService`                                           |
| Fotos, vídeos y audios subidos y sin usar          | 1 día                                                                                                                                       | `purgeOrphans` de Social y Citas                          |
| Lo mirado en el feed de Social (recomendaciones)   | 90 días; antes si la persona reinicia sus recomendaciones o borra la cuenta                                                                 | `recommendations.purgeExpired` (cada hora)                |
| Anuncios vistos en Reels                           | 90 días; antes si la persona borra la cuenta                                                                                                | `ads.purgeExpired` (cada hora)                            |
| Historias de Social                                | 24 horas visibles; después, en el archivo de la persona                                                                                     | Social (`STORY_HOURS`)                                    |
| Recuentos de analítica (anónimos)                  | 400 días (13 meses)                                                                                                                         | `AnalyticsService.purgeExpired`                           |
| Denuncias y decisiones de moderación               | Mientras dure la cuenta; la reclamación, 6 meses. Al borrarla se cierran sus casos y queda la decisión sin decir de quién era ni sus textos | Moderación (`RetentionService`)                           |
| Lo que decía una reseña al denunciarla             | Hasta que acaba el plazo para reclamar la decisión (183 días); antes si quien la escribió borra la cuenta                                   | Moderación (`RetentionService`)                           |
| Nombre y correo de quien avisa de contenido ilegal | Hasta que acaba el plazo para reclamar la decisión (183 días)                                                                               | `moderation.retention.purgeExpired`                       |
| Accesos temporales del personal a una persona      | 90 días tras caducar; antes si la persona borra la cuenta                                                                                   | `StaffSessionService.purgeExpired`, `grants.purgeAccount` |
| Casos de soporte                                   | Mientras dure la cuenta                                                                                                                     | Soporte                                                   |
| Sesiones e invitaciones del personal               | 90 días tras caducar; los retos de la llave, al caducar (minutos)                                                                           | `StaffSessionService.purgeExpired`                        |
| Decisiones propuestas a otra persona del equipo    | 90 días tras contestarse; antes si la persona borra la cuenta                                                                               | `StaffSessionService.purgeExpired`                        |
| Registro de accesos del personal                   | Sin borrado: es el registro encadenado que exige SEC-21                                                                                     | `@lumen/staff` (solo se añade)                            |
| Libro de operaciones de Banco                      | Sin borrado; al cerrar la cuenta queda sin datos de contacto                                                                                | `@lumen/wallet` (solo se añade, D-130)                    |
| Pedidos de Comida                                  | Mientras dure la cuenta; al borrarla quedan como tickets sin dirección ni notas, y las direcciones se borran                                | Comida (`purgeAccount`, D-132)                            |
| Contratos de Trabajo                               | Mientras dure la cuenta; al borrarla quedan sin el nombre de quien trabajaba                                                                | Trabajo (`purgeAccount`)                                  |
| Compras y ventas de la Tienda                      | Mientras dure la cuenta; al borrarla quedan sin nombre ni dirección, y la tienda deja de vender                                             | Tienda (`purgeAccount`, D-151)                            |

## Pendiente

- Plazo máximo de las denuncias, de las decisiones de moderación y de los casos de soporte de
  cuentas activas: lo fija el DPO con el registro de tratamientos (CUM-01).
- Copias de seguridad: en máquina propia, cifradas y 14 días (`infra/online/lumen.sh`); lo que se
  borra sigue en ellas hasta entonces. En Render y Neon hoy no hay copias propias (SEC-24).
- Plazo legal del libro de Banco (la normativa de blanqueo pide 10 años): lo confirma la entidad
  socia cuando la haya.
