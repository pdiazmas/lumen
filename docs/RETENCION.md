# Plazos de conservación y borrado (SEC-32)

Cada dato se guarda solo mientras sirve para lo que se recogió. El servidor borra lo caducado cada
hora (`apps/server/src/main.ts`) y borrar la cuenta lo borra todo en cascada en cada base: identidad,
mensajería, Social, Citas y soporte (`purgeAccount` de cada módulo; las denuncias se conservan, ver Pendiente). El borrado es real: se quitan
las filas y los archivos, no se marcan como borrados.

| Dato                                              | Plazo                                                                                                                 | Dónde se aplica                                 |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| Cuenta, perfil y ajustes                          | Hasta que la persona borra la cuenta                                                                                  | `PrivacyService.deleteAccount` y `purgeAccount` |
| Códigos de un solo uso                            | 1 día tras caducar (cuentan para el límite de intentos)                                                               | `RetentionService` de identidad                 |
| Retos de passkey y entradas a medias              | Al caducar (minutos)                                                                                                  | `RetentionService` de identidad                 |
| Tokens de sesión                                  | Al caducar (15 minutos el de acceso, 30 días el de refresco)                                                          | `RetentionService` de identidad                 |
| Sesiones cerradas (historial de dispositivos)     | 90 días                                                                                                               | `RetentionService` de identidad                 |
| Mensajes cifrados sin recoger                     | Hasta que el dispositivo los recoge, como mucho 30 días                                                               | `MessageService.purgeUndelivered`               |
| Adjuntos cifrados de chats                        | 30 días                                                                                                               | `AttachmentService.purgeExpired`                |
| Salas de llamada                                  | 24 horas                                                                                                              | `CallService.purgeExpired`                      |
| Copia cifrada de los chats                        | Hasta que se sustituye por otra o se borra la cuenta                                                                  | `BackupService`                                 |
| Fotos, vídeos y audios subidos y sin usar         | 1 día                                                                                                                 | `purgeOrphans` de Social y Citas                |
| Lo mirado en el feed de Social (recomendaciones)  | 90 días; antes si la persona reinicia sus recomendaciones o borra la cuenta                                           | `recommendations.purgeExpired` (cada hora)      |
| Anuncios vistos en Reels                          | 90 días; antes si la persona borra la cuenta                                                                          | `ads.purgeExpired` (cada hora)                  |
| Historias de Social                               | 24 horas visibles; después, en el archivo de la persona                                                               | Social (`STORY_HOURS`)                          |
| Recuentos de analítica (anónimos)                 | 400 días (13 meses)                                                                                                   | `AnalyticsService.purgeExpired`                 |
| Denuncias y decisiones de moderación              | Mientras dure la cuenta; la reclamación, 6 meses                                                                      | Moderación (`APPEAL_WINDOW_DAYS`)               |
| Casos de soporte                                  | Mientras dure la cuenta                                                                                               | Soporte                                         |
| Registro de accesos del personal                  | Sin borrado: es el registro encadenado que exige SEC-21                                                               | `@lumen/staff` (solo se añade)                  |
| Libro de operaciones de Banco                     | Sin borrado; al cerrar la cuenta queda sin datos de contacto                                                          | `@lumen/wallet` (solo se añade, D-130)          |
| Pedidos de Comida                                 | Mientras dure la cuenta; al borrarla quedan como tickets sin dirección ni notas, y las direcciones se borran          | Comida (`purgeAccount`, D-132)                  |
| Perfil, cartas, alertas y candidaturas de Trabajo | Mientras dure la cuenta; al borrarla se borran                                                                        | Trabajo (`purgeAccount`, D-140)                 |
| Contratos y pagos de turnos de Trabajo            | Los conserva la empresa; al borrar la cuenta quedan sin nombre ni comentarios, y los que estaban sin firmar se anulan | Trabajo (`contracts.purge`, D-152)              |
| Compras y ventas de la Tienda                     | Mientras dure la cuenta; al borrarla quedan sin nombre ni dirección, y la tienda deja de vender                       | Tienda (`purgeAccount`, D-151)                  |

## Pendiente

- Plazo de las denuncias y decisiones de moderación, y plazo máximo de los casos de soporte de
  cuentas activas: lo fija el DPO con el registro de tratamientos (CUM-01).
- Copias de seguridad de las bases: con el proveedor de producción (SEC-24), cifradas y con el mismo
  plazo máximo que el dato más largo que contengan.
- Plazo legal del libro de Banco (la normativa de blanqueo pide 10 años): lo confirma la entidad
  socia cuando la haya.
- Plazo de las candidaturas a ofertas cerradas mientras la cuenta sigue activa: lo fija el DPO.
