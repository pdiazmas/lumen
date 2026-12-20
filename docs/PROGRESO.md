# Progreso de LUMEN

Una fila por requisito: ID, estado (pendiente, en curso, hecho, bloqueado), rama, PR y fecha.
El estado de las tareas vive en el tablero de desarrollo; aquí está el detalle por requisito.
Al empezar una sesión, lee este archivo y continúa por la primera tarea sin terminar del tablero.

## Fase 0 · Cimientos

| ID     | Estado | Rama                         | PR  | Fecha      | Detalle                                                                                                                                                                                                                                                        |
| ------ | ------ | ---------------------------- | --- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEC-02 | hecho  | claude/project-thread-39avgz | #1  | 2026-12-20 | CI en `.github/workflows/ci.yml`: semgrep (reglas propias en `security/semgrep/` y conjuntos p/typescript, p/nodejs, p/secrets), lint con reglas de seguridad y de fronteras entre pilares.                                                                    |
| SEC-04 | hecho  | claude/project-thread-39avgz | #1  | 2026-12-20 | Dependencias fijadas (`save-exact`, lockfile), gitleaks, osv-scanner (excepciones con caducidad en `osv-scanner.toml`), SBOM SPDX con syft y trivy sobre la imagen del servidor. `pnpm audit`: 0 altas ni críticas.                                            |
| SEC-38 | hecho  | claude/project-thread-39avgz | #1  | 2026-12-20 | `docker compose up` levanta Postgres 18, Redis 8, almacenamiento S3 (RustFS) y el servidor; probado en local con /v1/health correcto. Solo datos sintéticos; `.env.example` sin secretos.                                                                      |
| NFR-13 | hecho  | claude/project-thread-39avgz | #1  | 2026-12-20 | Tokens de `packages/ui/design/tokens.json` generados a código; prueba de contraste WCAG AA de todos los pares texto/fondo en ambos temas.                                                                                                                      |
| NFR-21 | hecho  | claude/project-thread-39avgz | #1  | 2026-12-20 | Los 19 componentes del sistema de diseño en `packages/ui` (más IconButton), con roles y etiquetas de accesibilidad, áreas táctiles de 44 px y escalado de texto del sistema. 37 pruebas.                                                                       |
| NFR-14 | hecho  | claude/project-thread-39avgz | #1  | 2026-12-20 | `packages/i18n` con es, ca y en (paridad de claves probada); `packages/contracts` con esquemas zod, errores y OpenAPI generado en `docs/api/openapi.json`; `packages/crypto` con libsodium y Signal (13 pruebas).                                              |
| TRV-18 | hecho  | claude/project-thread-39avgz | #1  | 2026-12-20 | `LUMEN_PILLARS` decide qué pilares entran en el binario (Metro sustituye los demás por un módulo vacío) y `@lumen/flags` decide en tiempo de ejecución (ciudades, grupos, interruptor de apagado). `pnpm pillars:verify` comprueba web e iOS con social,citas. |
| TRV-01 | hecho  | claude/project-thread-39avgz | #1  | 2026-12-20 | Esqueleto Expo Router: Bienvenida, Inicio (vacío), Ajustes de idioma y tema, barra de pilares en móvil y barra lateral en ordenador, tema oscuro por defecto y claro.                                                                                          |

## Tareas de la fase 0 en el tablero

| Tarea | Estado | Nota                                                                                                                   |
| ----- | ------ | ---------------------------------------------------------------------------------------------------------------------- |
| t001  | hecho  | Repositorio creado por Pau.                                                                                            |
| t002  | hecho  | Monorepo pnpm + Turborepo con apps/, core/, pillars/, packages/, infra/, security/, e2e/, docs/; AGENTS.md en la raíz. |
| t003  | hecho  | Repositorio público; regla «Ramas principales» activa en main, test, alpha y beta.                                     |
| t004  | hecho  | SEC-02, SEC-04.                                                                                                        |
| t005  | hecho  | SEC-38.                                                                                                                |
| t006  | hecho  | NFR-13, NFR-21.                                                                                                        |
| t007  | hecho  | NFR-14.                                                                                                                |
| t008  | hecho  | TRV-18.                                                                                                                |
| t009  | hecho  | TRV-01.                                                                                                                |

## Fase 1 · Núcleo

| ID     | Estado   | Rama                         | PR  | Fecha      | Detalle                                                                                                                                            |
| ------ | -------- | ---------------------------- | --- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| NUC-01 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Registro con teléfono o correo y código de un solo uso (límite por hora, código guardado como resumen con clave, destino sellado).                 |
| NUC-02 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Nombre de usuario único con validación y sugerencias.                                                                                              |
| NUC-03 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Passkeys (WebAuthn) para entrar; probadas en navegador. En iPhone hacen falta cuenta de desarrollador de Apple y dominio (D-21).                   |
| NUC-04 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Segundo factor con contraseña para quien no tiene passkey.                                                                                         |
| NUC-05 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Verificación de identidad con documento y selfie a través de un proveedor simulado (D-24).                                                         |
| NUC-06 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Verificación de edad: el proveedor solo aprueba a mayores de 18; Citas exige verificación.                                                         |
| NUC-07 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Insignia de verificado en la cuenta y en Seguridad.                                                                                                |
| NUC-09 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Modos Social, Citas y Trabajo con visibilidad, mensajes y ubicación por modo, validados en el servidor.                                            |
| NUC-10 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Cada cruce entre modos (contactos→Citas, reseñas→Trabajo, pedidos→Comida) pide permiso propio y se puede retirar.                                  |
| NUC-11 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Sesiones por dispositivo con tokens opacos de vida corta y refresco rotatorio; reutilizar un refresco revoca la sesión.                            |
| NUC-13 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Lista de sesiones y cierre de una o de todas las demás. Vincular ordenador con QR llega con la mensajería (fase 2).                                |
| NUC-14 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Recuperación sin pistas sobre si la cuenta existe: verificación de identidad, espera de 24 h, aviso a los contactos y cancelación desde Seguridad. |
| NUC-15 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Bienvenida: pilares, modos y permisos opcionales (todos desactivados de inicio) tras crear la passkey.                                             |
| NUC-16 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Avisos por tema, horas de silencio y contenido en pantalla bloqueada (desactivado de inicio).                                                      |
| NUC-17 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Historial de consentimientos con fecha y versión; una versión antigua cuenta como no concedida.                                                    |
| NUC-19 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Bloqueo global: vale en todos los pilares; lista de bloqueados en Privacidad.                                                                      |
| NUC-23 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Descarga de datos al momento por secciones (por ahora, la cuenta; cada pilar añade la suya).                                                       |
| NUC-24 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Borrado de cuenta con confirmación explícita y borrado en cascada.                                                                                 |
| NUC-25 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Bloqueo de emergencia: congela la cuenta y cierra las demás sesiones; se reactiva con selfie nuevo y passkey o contraseña.                         |
| SEC-09 | en curso | claude/project-thread-39avgz | #2  | 2026-12-20 | Passkeys y tokens opacos rotatorios hechos. Falta la detección de duplicado de SIM (con proveedor real) y biometría nativa.                        |
| SEC-12 | en curso | claude/project-thread-39avgz | #2  | 2026-12-20 | Validación zod estricta en todas las rutas, límites por IP en acceso, exportación y borrado. Faltan límites por usuario y dispositivo.             |
| SEC-15 | en curso | claude/project-thread-39avgz | #2  | 2026-12-20 | Contactos y destinos de códigos sellados con subclaves derivadas de la clave maestra de identidad. Falta el resto de pilares.                      |

## Tareas de la fase 1 en el tablero

| Tarea | Estado | Nota                                    |
| ----- | ------ | --------------------------------------- |
| t010  | hecho  | NUC-01 a NUC-04.                        |
| t011  | hecho  | NUC-11, NUC-13.                         |
| t012  | hecho  | NUC-05 a NUC-07.                        |
| t013  | hecho  | NUC-09, NUC-10.                         |
| t014  | hecho  | NUC-17, NUC-23, NUC-24.                 |
| t015  | hecho  | NUC-14, NUC-15, NUC-16, NUC-19, NUC-25. |

## Fase 2 · Mensajería

| ID     | Estado   | Rama                         | PR  | Fecha      | Detalle                                                                                                                                                                                                                                                                                                                                                        |
| ------ | -------- | ---------------------------- | --- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MSG-01 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Chat individual con el protocolo Signal oficial (X3DH + PQXDH y doble trinquete): `@lumen/crypto/engine`, módulo nativo `apps/mobile/modules/lumen-signal` (Swift y Kotlin sobre libsignal 0.110.0), cliente común en `core/messaging/client` y servidor que solo guarda claves públicas y sobres opacos. Una bandeja por modo. En web, aviso sin chat (D-29). |
| MSG-28 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Copia cifrada en el móvil con XChaCha20-Poly1305 atada a la cuenta; el servidor guarda bytes opacos en S3 (RustFS en local). Copia diaria automática al abrir la app y restauración con código de recuperación (D-31).                                                                                                                                         |
| SEC-17 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Número de seguridad (60 cifras) y QR con escaneo; una identidad nueva de un contacto bloquea el envío hasta aceptarla.                                                                                                                                                                                                                                         |
| MSG-04 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Notas de voz de hasta 15 minutos con barra de grabación y reproductor. Transcripción solo en el móvil (`expo-speech-recognition` con `requiresOnDeviceRecognition`); si el móvil no puede hacerla sin red, no se transcribe (D-34).                                                                                                                            |
| MSG-09 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Fotos, vídeos y documentos cifrados en el móvil por trozos (XChaCha20-Poly1305 secretstream, 64 KiB) con una clave por archivo que viaja dentro del mensaje cifrado. El servidor guarda solo los bytes cifrados 30 días (D-35). «Enviar en alta calidad»: fotos sin reducir y archivos de hasta 2 GB; sin ella, fotos a 1600 px y hasta 100 MB (D-36).         |
| MSG-10 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Reacciones, responder con cita, reenviar (marcado como reenviado y sin volver a subir el adjunto), copiar, editar hasta 15 minutos y borrar para todos. Todo viaja cifrado y solo el autor puede editar o borrar.                                                                                                                                              |
| MSG-36 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Compartir contactos de LUMEN (tarjeta con botón «Escribir») y documentos.                                                                                                                                                                                                                                                                                      |
| MSG-02 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Grupos privados de hasta 256 personas: el servidor no sabe que existen (D-38). Administradores, permisos (enviar, añadir, renombrar) que comprueba cada miembro al recibir un cambio, y menciones con @usuario.                                                                                                                                                |
| MSG-03 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Cada miembro pone su etiqueta en cada grupo («Organiza»); se ve junto a su nombre en el chat y en la info del grupo.                                                                                                                                                                                                                                           |
| MSG-13 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Encuestas de 2 a 12 opciones, de una o varias respuestas, en chats y grupos; votar y retirar el voto.                                                                                                                                                                                                                                                          |
| MSG-14 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Eventos con fecha, lugar y asistencia (va, quizá, no va) y recordatorios en el móvil un día y una hora antes (D-39).                                                                                                                                                                                                                                           |
| MSG-05 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Fotos y vídeos de una sola vez: se abren a pantalla completa sin capturas (`expo-screen-capture`), se borran al cerrar y no se reenvían ni se copian.                                                                                                                                                                                                          |
| MSG-06 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Mensajes temporales de 24 horas, 7 días o 90 días en chats y grupos, con aviso en el chat; cada móvil borra el mensaje y su archivo al vencer. Al crear un grupo se pueden activar a 7 días.                                                                                                                                                                   |
| MSG-07 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Ocultar un chat tras un código secreto; se escribe en el buscador de la bandeja para verlo (D-43).                                                                                                                                                                                                                                                             |
| MSG-33 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Solicitudes de mensaje aparte de la bandeja, con Aceptar, Borrar y Bloquear; no se confirma la lectura hasta aceptarlas (D-42).                                                                                                                                                                                                                                |
| MSG-34 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Confirmaciones de lectura recíprocas y desactivables; no se emite última conexión ni estado en línea (D-41). Enlace a Bloqueados.                                                                                                                                                                                                                              |
| MSG-40 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Denunciar desde un mensaje o la info del contacto, con motivo, los últimos 5 mensajes de texto y bloqueo opcional; `POST /v1/messaging/reports`.                                                                                                                                                                                                               |
| MSG-41 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Cuenta de reenvíos cifrada: «Reenviado muchas veces» desde 5 y reenvío a un solo chat; si no, a 5 como máximo (D-40).                                                                                                                                                                                                                                          |
| MSG-17 | en curso | claude/project-thread-39avgz | #3  | 2026-12-20 | Llamadas de voz y vídeo 1:1 y de grupo con LiveKit propio y medios cifrados de extremo a extremo; la clave viaja por el chat Signal (D-44). Suenan con la app abierta (D-45). Faltan filtros y efectos (D-46).                                                                                                                                                 |
| MSG-18 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Pestaña Llamadas: historial cifrado en el móvil, nueva llamada, volver a llamar y enlaces para unirse con admisión (la clave se da al admitir).                                                                                                                                                                                                                |
| SEC-31 | en curso | claude/project-thread-39avgz | #3  | 2026-12-20 | Las fotos se vuelven a codificar en el móvil antes de cifrarlas, sin EXIF ni ubicación. El análisis de malware en el servidor no es posible en el chat cifrado (D-33); se aplicará a las subidas públicas (Social).                                                                                                                                            |
| SEC-18 | en curso | claude/project-thread-39avgz | #3  | 2026-12-20 | El servidor no puede leer el contenido: sobres opacos con relleno a 160 bytes y borrado al confirmar la entrega. Falta el remitente sellado (sealed sender).                                                                                                                                                                                                   |

## Tareas de la fase 2 en el tablero

| Tarea | Estado | Nota                                                                                      |
| ----- | ------ | ----------------------------------------------------------------------------------------- |
| t016  | hecho  | MSG-01, MSG-28, SEC-17. El código nativo no se ha podido compilar en este entorno (D-30). |
| t017  | hecho  | MSG-04, MSG-09, MSG-10, MSG-36; SEC-31 en parte.                                          |
| t018  | hecho  | MSG-02, MSG-03, MSG-13, MSG-14.                                                           |
| t019  | hecho  | MSG-05, MSG-06, MSG-07, MSG-33, MSG-34, MSG-40, MSG-41.                                   |
| t020  | hecho  | MSG-18; MSG-17 sin filtros ni efectos (D-46).                                             |

## Fase 3 · Social

| ID     | Estado   | Rama                         | PR  | Fecha      | Detalle                                                                                                                                                                                                                                                                                                           |
| ------ | -------- | ---------------------------- | --- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SOC-01 | hecho    | claude/project-thread-39avgz | #5  | 2026-12-20 | Perfil con nombre, biografía de 150 caracteres, enlace https, foto sin metadatos, recuentos, cuadrícula de publicaciones, compartir y perfil ajeno con «Lo siguen…».                                                                                                                                              |
| SOC-02 | hecho    | claude/project-thread-39avgz | #5  | 2026-12-20 | Seguir, cuenta pública o privada con solicitudes (aceptar, rechazar, aceptar todas al pasar a pública), eliminar seguidores y listas paginadas que una cuenta privada solo enseña a quien la sigue. Bloquear rompe la relación.                                                                                   |
| SOC-03 | hecho    | claude/project-thread-39avgz | #5  | 2026-12-20 | Mejores amigos: lista privada de hasta 100 con sugeridos entre quien sigues; las historias la usarán (t023).                                                                                                                                                                                                      |
| SOC-04 | en curso | claude/project-thread-39avgz | #5  | 2026-12-20 | Carruseles de hasta 10 fotos recodificadas sin metadatos, reordenables y editables. El servidor ya admite vídeos en carruseles; falta elegirlos desde la app (D-66).                                                                                                                                              |
| SOC-05 | hecho    | claude/project-thread-39avgz | #5  | 2026-12-20 | Reels: vídeo vertical de hasta 3 minutos recodificado sin metadatos, pantalla de Reels a pantalla completa, pestaña Reels en el perfil y música por título y artista (D-59).                                                                                                                                      |
| SOC-06 | hecho    | claude/project-thread-39avgz | #5  | 2026-12-20 | Editor de vídeo: recorte, texto encima, música, filtros y subtítulos automáticos reconocidos en el móvil y corregibles. Plantillas y color quedan pendientes (D-66).                                                                                                                                              |
| SOC-08 | en curso | claude/project-thread-39avgz | #5  | 2026-12-20 | Historias de 24 horas con foto, público «Todos» o «Mejores amigos», stickers de encuesta, pregunta, enlace https, lugar, música (solo título) y mención; vistas, votos y respuestas solo para la autora; respuesta por el chat cifrado. Falta vídeo (t024) y «Añadir a tu historia» desde una publicación (D-62). |
| SOC-09 | hecho    | claude/project-thread-39avgz | #5  | 2026-12-20 | Destacadas en el perfil con nombre y portada; siguen visibles tras las 24 horas y respetan el público de cada historia.                                                                                                                                                                                           |
| SOC-11 | hecho    | claude/project-thread-39avgz | #5  | 2026-12-20 | Feed «Para ti» (seguidos y recomendadas de cuentas públicas, D-53), «Siguiendo» cronológico y «Amigos».                                                                                                                                                                                                           |
| SOC-17 | hecho    | claude/project-thread-39avgz | #5  | 2026-12-20 | Me gusta (con recuento ocultable), comentarios con me gusta y borrado, guardar en «Todo» y en colecciones, y compartir por el chat cifrado o con enlace.                                                                                                                                                          |
| SOC-30 | hecho    | claude/project-thread-39avgz | #5  | 2026-12-20 | #etiquetas y @menciones en publicaciones, comentarios e historias (sticker de mención), páginas de etiqueta (destacadas, recientes, seguir) y avisos en Actividad.                                                                                                                                                |
| SOC-31 | hecho    | claude/project-thread-39avgz | #5  | 2026-12-20 | Cámara propia con filtros Normal, Cálido, Mono, Grano y Noche; vista previa en la cámara y filtro real aplicado por el servidor a fotos y vídeos.                                                                                                                                                                 |

## Tareas de la fase 3 en el tablero

| Tarea | Estado | Nota                                                                                 |
| ----- | ------ | ------------------------------------------------------------------------------------ |
| t021  | hecho  | SOC-02, SOC-03; SOC-01 sin foto ni cuadrícula (D-47).                                |
| t022  | hecho  | SOC-01, SOC-11, SOC-17; SOC-04 sin vídeo y SOC-30 sin historias.                     |
| t023  | hecho  | SOC-09, SOC-30; SOC-08 sin vídeo ni «Añadir a tu historia» (D-62).                   |
| t024  | hecho  | SOC-05, SOC-06, SOC-31; vídeo en carrusel e historias desde la app pendiente (D-66). |

## Cómo comprobarlo

```sh
nvm use            # Node 24 (libsignal lo exige)
corepack enable && pnpm install
pnpm check         # formato, lint, compilación, tipos, pruebas y pilares
docker compose up  # entorno local
pnpm --filter @lumen/mobile start   # app en Expo
```
