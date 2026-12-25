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
| NFR-14 | hecho  | claude/project-thread-39avgz | #1  | 2026-12-20 | `packages/i18n` con es, ca y en (paridad de claves probada); `packages/contracts` con esquemas zod, errores y OpenAPI generado en `docs/api/openapi.json`; `packages/crypto` con libsodium y el núcleo propio en Rust (D-125).                                 |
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

| ID     | Estado   | Rama                         | PR  | Fecha      | Detalle                                                                                                                                                                                                                                                                                         |
| ------ | -------- | ---------------------------- | --- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NUC-01 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Registro con teléfono o correo y código de un solo uso (límite por hora, código guardado como resumen con clave, destino sellado). Envío real por email (Brevo) y SMS (Twilio) al poner sus claves (D-149).                                                                                     |
| NUC-02 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Nombre de usuario único con validación y sugerencias.                                                                                                                                                                                                                                           |
| NUC-03 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Passkeys (WebAuthn) para entrar; probadas en navegador. En iPhone hacen falta cuenta de desarrollador de Apple y dominio (D-21).                                                                                                                                                                |
| NUC-04 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Segundo factor con contraseña para quien no tiene passkey.                                                                                                                                                                                                                                      |
| NUC-05 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Verificación de identidad con documento y selfie a través de un proveedor simulado (D-24).                                                                                                                                                                                                      |
| NUC-06 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Verificación de edad: el proveedor solo aprueba a mayores de 18; Citas exige verificación.                                                                                                                                                                                                      |
| NUC-07 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Insignia de verificado en la cuenta y en Seguridad.                                                                                                                                                                                                                                             |
| NUC-09 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Modos Social, Citas y Trabajo con visibilidad, mensajes y ubicación por modo, validados en el servidor.                                                                                                                                                                                         |
| NUC-10 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Cada cruce entre modos (contactos→Citas, reseñas→Trabajo, pedidos→Comida) pide permiso propio y se puede retirar.                                                                                                                                                                               |
| NUC-11 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Sesiones por dispositivo con tokens opacos de vida corta y refresco rotatorio; reutilizar un refresco revoca la sesión.                                                                                                                                                                         |
| NUC-13 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Lista de sesiones y cierre de una o de todas las demás. Vincular ordenador con QR llega con la mensajería (fase 2).                                                                                                                                                                             |
| NUC-14 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Recuperación sin pistas sobre si la cuenta existe: verificación de identidad, espera de 24 h, aviso a los contactos y cancelación desde Seguridad.                                                                                                                                              |
| NUC-15 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Bienvenida: pilares, modos y permisos opcionales (todos desactivados de inicio) tras crear la passkey.                                                                                                                                                                                          |
| NUC-16 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Avisos por tema, horas de silencio y contenido en pantalla bloqueada (desactivado de inicio).                                                                                                                                                                                                   |
| NUC-17 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Historial de consentimientos con fecha y versión; una versión antigua cuenta como no concedida.                                                                                                                                                                                                 |
| NUC-19 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Bloqueo global: vale en todos los pilares; lista de bloqueados en Privacidad.                                                                                                                                                                                                                   |
| NUC-23 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Descarga de datos al momento por secciones (por ahora, la cuenta; cada pilar añade la suya).                                                                                                                                                                                                    |
| NUC-24 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Borrado de cuenta con confirmación explícita y borrado en cascada.                                                                                                                                                                                                                              |
| NUC-25 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Bloqueo de emergencia: congela la cuenta y cierra las demás sesiones; se reactiva con selfie nuevo y passkey o contraseña.                                                                                                                                                                      |
| SEC-09 | en curso | claude/project-thread-39avgz | #2  | 2026-12-20 | Passkeys y tokens opacos rotatorios hechos. Falta la detección de duplicado de SIM (con proveedor real) y biometría nativa.                                                                                                                                                                     |
| SEC-12 | hecho    | claude/project-thread-39avgz | #2  | 2026-12-20 | Validación zod estricta en todas las rutas, límites por IP en acceso, exportación y borrado. Faltan límites por usuario y dispositivo.                                                                                                                                                          |
| SEC-15 | en curso | claude/project-thread-39avgz | —   | 2026-12-21 | Contactos y destinos de códigos sellados con subclaves de la clave maestra de identidad (#2). Citas cifra orientación, intención, preferencias, fotos, notas de voz y pruebas de denuncias con su propia clave maestra (D-90, D-92). Faltan los pilares que vienen y la rotación con KMS o HSM. |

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

| ID     | Estado   | Rama                         | PR  | Fecha      | Detalle                                                                                                                                                                                                                                                                                                                                                             |
| ------ | -------- | ---------------------------- | --- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MSG-01 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Chat individual con Olm (3DH y doble trinquete) de vodozemac en un núcleo propio en Rust (D-125): `@lumen/crypto/engine`, módulo nativo `apps/mobile/modules/lumen-crypto` (Swift y Kotlin sobre UniFFI), cliente común en `core/messaging/client` y servidor que solo guarda claves públicas y sobres opacos. Una bandeja por modo. En web, aviso sin chat (D-29). |
| MSG-28 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Copia cifrada en el móvil con XChaCha20-Poly1305 atada a la cuenta; el servidor guarda bytes opacos en S3 (RustFS en local). Copia diaria automática al abrir la app y restauración con código de recuperación (D-31).                                                                                                                                              |
| SEC-17 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Número de seguridad (60 cifras) y QR con escaneo; una identidad nueva de un contacto bloquea el envío hasta aceptarla.                                                                                                                                                                                                                                              |
| MSG-04 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Notas de voz de hasta 15 minutos con barra de grabación y reproductor. Transcripción solo en el móvil (`expo-speech-recognition` con `requiresOnDeviceRecognition`); si el móvil no puede hacerla sin red, no se transcribe (D-34).                                                                                                                                 |
| MSG-09 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Fotos, vídeos y documentos cifrados en el móvil por trozos (XChaCha20-Poly1305 secretstream, 64 KiB) con una clave por archivo que viaja dentro del mensaje cifrado. El servidor guarda solo los bytes cifrados 30 días (D-35). «Enviar en alta calidad»: fotos sin reducir y archivos de hasta 2 GB; sin ella, fotos a 1600 px y hasta 100 MB (D-36).              |
| MSG-10 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Reacciones, responder con cita, reenviar (marcado como reenviado y sin volver a subir el adjunto), copiar, editar hasta 15 minutos y borrar para todos. Todo viaja cifrado y solo el autor puede editar o borrar.                                                                                                                                                   |
| MSG-36 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Compartir contactos de LUMEN (tarjeta con botón «Escribir») y documentos.                                                                                                                                                                                                                                                                                           |
| MSG-02 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Grupos privados de hasta 256 personas: el servidor no sabe que existen (D-38). Administradores, permisos (enviar, añadir, renombrar) que comprueba cada miembro al recibir un cambio, y menciones con @usuario.                                                                                                                                                     |
| MSG-03 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Cada miembro pone su etiqueta en cada grupo («Organiza»); se ve junto a su nombre en el chat y en la info del grupo.                                                                                                                                                                                                                                                |
| MSG-13 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Encuestas de 2 a 12 opciones, de una o varias respuestas, en chats y grupos; votar y retirar el voto.                                                                                                                                                                                                                                                               |
| MSG-14 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Eventos con fecha, lugar y asistencia (va, quizá, no va) y recordatorios en el móvil un día y una hora antes (D-39).                                                                                                                                                                                                                                                |
| MSG-05 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Fotos y vídeos de una sola vez: se abren a pantalla completa sin capturas (`expo-screen-capture`), se borran al cerrar y no se reenvían ni se copian.                                                                                                                                                                                                               |
| MSG-06 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Mensajes temporales de 24 horas, 7 días o 90 días en chats y grupos, con aviso en el chat; cada móvil borra el mensaje y su archivo al vencer. Al crear un grupo se pueden activar a 7 días.                                                                                                                                                                        |
| MSG-07 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Ocultar un chat tras un código secreto; se escribe en el buscador de la bandeja para verlo (D-43).                                                                                                                                                                                                                                                                  |
| MSG-33 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Solicitudes de mensaje aparte de la bandeja, con Aceptar, Borrar y Bloquear; no se confirma la lectura hasta aceptarlas (D-42).                                                                                                                                                                                                                                     |
| MSG-34 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Confirmaciones de lectura recíprocas y desactivables; no se emite última conexión ni estado en línea (D-41). Enlace a Bloqueados.                                                                                                                                                                                                                                   |
| MSG-40 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Denunciar desde un mensaje o la info del contacto, con motivo, los últimos 5 mensajes de texto y bloqueo opcional; `POST /v1/messaging/reports`.                                                                                                                                                                                                                    |
| MSG-41 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Cuenta de reenvíos cifrada: «Reenviado muchas veces» desde 5 y reenvío a un solo chat; si no, a 5 como máximo (D-40).                                                                                                                                                                                                                                               |
| MSG-17 | en curso | claude/project-thread-39avgz | #3  | 2026-12-20 | Llamadas de voz y vídeo 1:1 y de grupo con LiveKit propio y medios cifrados de extremo a extremo; la clave viaja por el chat cifrado (D-44). Suenan con la app abierta (D-45). Faltan filtros y efectos (D-46).                                                                                                                                                     |
| MSG-18 | hecho    | claude/project-thread-39avgz | #3  | 2026-12-20 | Pestaña Llamadas: historial cifrado en el móvil, nueva llamada, volver a llamar y enlaces para unirse con admisión (la clave se da al admitir).                                                                                                                                                                                                                     |
| SEC-31 | en curso | claude/project-thread-39avgz | #3  | 2026-12-20 | Las fotos se vuelven a codificar en el móvil antes de cifrarlas, sin EXIF ni ubicación. El análisis de malware en el servidor no es posible en el chat cifrado (D-33); se aplicará a las subidas públicas (Social).                                                                                                                                                 |
| SEC-18 | en curso | claude/project-thread-39avgz | #3  | 2026-12-20 | El servidor no puede leer el contenido: sobres opacos con relleno a 160 bytes y borrado al confirmar la entrega. Falta el remitente sellado (sealed sender).                                                                                                                                                                                                        |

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
| SOC-11 | hecho    | claude/project-thread-39avgz | #5  | 2026-12-20 | Feed «Para ti» (seguidos y recomendadas de cuentas públicas, D-53), «Siguiendo» cronológico y «Amigos». Desde el 22-12 (PR #19, D-135, D-136): «Para ti» por persona según lo que mira y hace, y feed a pantalla completa que se abre desde Inicio.                                                               |
| SOC-12 | hecho    | claude/project-thread-39avgz | #5  | 2026-12-20 | Explorar: búsqueda de personas, etiquetas y lugares, cuadrícula de recomendadas de cuentas que no sigues y chips de interés (comida, música, deporte, viajes, arte), y página de cada lugar.                                                                                                                      |
| SOC-14 | hecho    | claude/project-thread-39avgz | #5  | 2026-12-20 | Reposts con nota de publicaciones de cuentas públicas si el autor lo permite, pestaña «Reposts» en el perfil con crédito al autor; desaparecen al archivar, bloquear o pasar a privada.                                                                                                                           |
| SOC-16 | hecho    | claude/project-thread-39avgz | #5  | 2026-12-20 | Coautores: hasta 5 personas que sigues, invitadas al publicar; aceptan o rechazan desde Actividad y la publicación sale en los dos perfiles. Se puede dejar de ser coautora.                                                                                                                                      |
| SOC-17 | hecho    | claude/project-thread-39avgz | #5  | 2026-12-20 | Me gusta (con recuento ocultable), comentarios con me gusta y borrado, guardar en «Todo» y en colecciones, y compartir por el chat cifrado o con enlace.                                                                                                                                                          |
| SOC-24 | hecho    | claude/project-thread-39avgz | #5  | 2026-12-20 | Controles de seguridad: palabras ocultas (sin acentos ni mayúsculas), restringir, limitar interacciones a seguidores de más de 7 días, quién puede comentar, etiquetarte y repostear, ocultar recuentos de me gusta, denunciar publicación, comentario, historia o cuenta, y bloquear.                            |
| SOC-25 | hecho    | claude/project-thread-39avgz | #5  | 2026-12-20 | Etiqueta de IA en publicaciones (al publicar) y en cuentas (al editar el perfil).                                                                                                                                                                                                                                 |
| SOC-30 | hecho    | claude/project-thread-39avgz | #5  | 2026-12-20 | #etiquetas y @menciones en publicaciones, comentarios e historias (sticker de mención), páginas de etiqueta (destacadas, recientes, seguir) y avisos en Actividad.                                                                                                                                                |
| SOC-31 | hecho    | claude/project-thread-39avgz | #5  | 2026-12-20 | Cámara propia con filtros Normal, Cálido, Mono, Grano y Noche; vista previa en la cámara y filtro real aplicado por el servidor a fotos y vídeos.                                                                                                                                                                 |
| SOC-33 | hecho    | claude/project-thread-39avgz | #5  | 2026-12-20 | Archivo: ocultar publicaciones sin borrarlas y ver historias pasadas; solo lo ve su autora.                                                                                                                                                                                                                       |
| SOC-36 | hecho    | claude/project-thread-39avgz | #5  | 2026-12-20 | Contenido sensible en Explorar y Reels: «Menos» quita todo lo denunciado, «Estándar» lo denunciado por 3 cuentas y «Más» nada; lo que denuncias no te vuelve a salir (D-69).                                                                                                                                      |

## Tareas de la fase 3 en el tablero

| Tarea | Estado | Nota                                                                                      |
| ----- | ------ | ----------------------------------------------------------------------------------------- |
| t021  | hecho  | SOC-02, SOC-03; SOC-01 sin foto ni cuadrícula (D-47).                                     |
| t022  | hecho  | SOC-01, SOC-11, SOC-17; SOC-04 sin vídeo y SOC-30 sin historias.                          |
| t023  | hecho  | SOC-09, SOC-30; SOC-08 sin vídeo ni «Añadir a tu historia» (D-62).                        |
| t024  | hecho  | SOC-05, SOC-06, SOC-31; vídeo en carrusel e historias desde la app pendiente (D-66).      |
| t025  | hecho  | SOC-12, SOC-14, SOC-16, SOC-24, SOC-25, SOC-33, SOC-36, y pestaña «Etiquetas» del perfil. |

## Fase 4 · Citas

| ID     | Estado   | Rama                         | PR  | Fecha      | Detalle                                                                                                                                                                                                                                                                                                           |
| ------ | -------- | ---------------------------- | --- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CIT-01 | hecho    | claude/project-thread-39avgz | —   | 2026-12-21 | Perfil de Citas independiente con 3 a 6 fotos sin metadatos y de 1 a 3 respuestas a preguntas en texto, foto o voz (30 s, recodificada sin metadatos), profesión y ciudad; «Así te ven» con lo completo que está. Capítulos e integraciones son V2 (D-73).                                                        |
| CIT-02 | hecho    | claude/project-thread-39avgz | —   | 2026-12-21 | Intención (pareja estable, algo sin compromiso, aún no lo sé, amistad) al darse de alta y en el perfil.                                                                                                                                                                                                           |
| CIT-03 | hecho    | claude/project-thread-39avgz | —   | 2026-12-21 | Sin identidad verificada no se puede crear el perfil ni ver otros; la portada lleva a verificar. Perder la verificación oculta el perfil. Edad desde la fecha de nacimiento (D-72).                                                                                                                               |
| CIT-05 | hecho    | claude/project-thread-39avgz | —   | 2026-12-21 | Descubrir enseña un perfil cada vez, entero, de personas verificadas que encajan en las preferencias de las dos (género, edad y distancia), sin bloqueos ni perfiles ya vistos; si se acaban y se ha pedido, amplía edad y distancia. Distancia en km desde una ubicación aproximada (D-77).                      |
| CIT-06 | hecho    | claude/project-thread-39avgz | —   | 2026-12-21 | Me gusta al perfil o a una respuesta, con mensaje opcional de 140 caracteres; el like mutuo es match. Pasar no lo vuelve a enseñar.                                                                                                                                                                               |
| CIT-07 | hecho    | claude/project-thread-39avgz | —   | 2026-12-21 | Un like destacado gratis cada 7 días, con cuántos quedan (D-78).                                                                                                                                                                                                                                                  |
| CIT-09 | hecho    | claude/project-thread-39avgz | —   | 2026-12-21 | «Te han dado like»: con Plus o Premium se ve quién, qué le gustó y su mensaje, y se puede devolver el like; gratis, solo cuántos y cuándo, difuminados (D-88).                                                                                                                                                    |
| CIT-28 | hecho    | claude/project-thread-39avgz | —   | 2026-12-21 | Pausar el perfil (no sale en Descubrir ni se descubre, se conservan matches y chats) y modo incógnito (solo te ve quien te ha dado like), gratis (D-86).                                                                                                                                                          |
| CIT-30 | hecho    | claude/project-thread-39avgz | —   | 2026-12-21 | Planes Gratis, Plus y Premium con más likes destacados, ver quién te ha dado like, filtro por intención y prioridad en Descubrir. Compra simulada, sin cobro (D-88, D-89).                                                                                                                                        |
| CIT-36 | hecho    | claude/project-thread-39avgz | —   | 2026-12-21 | Ocultarse de los contactos de la agenda (solo se suben los teléfonos, que no se guardan) y de personas concretas: no os veis en Descubrir (D-87).                                                                                                                                                                 |
| CIT-10 | hecho    | claude/project-thread-39avgz | —   | 2026-12-21 | El like mutuo es match: pantalla «Os habéis gustado» con lo que le gustó de ti, lista de matches con «Tu turno» y «Su turno» y chat cifrado de extremo a extremo en modo Citas, que solo existe con un match (D-79).                                                                                              |
| CIT-11 | hecho    | claude/project-thread-39avgz | —   | 2026-12-21 | Pregunta propia para empezar (140 caracteres) en el perfil; el match la responde desde su pantalla y la respuesta es el primer mensaje del chat (D-81).                                                                                                                                                           |
| CIT-38 | hecho    | claude/project-thread-39avgz | —   | 2026-12-21 | Deshacer el match, con confirmación, desde las opciones del match: las dos personas dejan de verse en Citas y el chat se borra en los dos móviles (D-79, D-80).                                                                                                                                                   |
| CIT-21 | hecho    | claude/project-thread-39avgz | —   | 2026-12-21 | Antes de enviar algo que parece ofensivo en el chat de Citas, aviso con «Editar» o «Enviar igualmente»; lo ofensivo recibido llega oculto hasta tocarlo. Se detecta en el propio móvil (D-82).                                                                                                                    |
| CIT-22 | hecho    | claude/project-thread-39avgz | —   | 2026-12-21 | En el chat de Citas, las fotos y vídeos recibidos llegan ocultos y se ven al tocarlos (D-83).                                                                                                                                                                                                                     |
| CIT-23 | hecho    | claude/project-thread-39avgz | —   | 2026-12-21 | «Seguridad en la cita»: con quién, dónde y cuándo va por el chat cifrado a un contacto de confianza, con una pregunta en el móvil dos horas después. En la cita, «Necesito ayuda» avisa al contacto con la ubicación y ofrece llamar al 112; al terminar, le dice que todo va bien. Consejos de seguridad (D-84). |
| CIT-24 | hecho    | claude/project-thread-39avgz | —   | 2026-12-21 | Denunciar un perfil desde Descubrir o desde el match, con motivo, detalle y, si se quiere, sus últimos 5 mensajes; las dos personas dejan de verse en Citas y el chat se borra (D-85).                                                                                                                            |
| CIT-34 | hecho    | claude/project-thread-39avgz | —   | 2026-12-21 | Preferencias de géneros, edad (18–99), distancia (5–160 km) y ampliar el rango si se acaban los perfiles; por defecto, unos años alrededor de la propia edad (D-74).                                                                                                                                              |
| CUM-01 | en curso | claude/project-thread-39avgz | —   | 2026-12-21 | Evaluación de impacto de Citas en `docs/legal/evaluacion-impacto-citas.md` (pendiente de firma del DPO) y consentimiento explícito con fecha y versión al crear el perfil (D-91). Faltan las de Banco y biometría, y el registro de tratamientos.                                                                 |

Revisión de AppSec del pilar: `security/reviews/citas-fase4.md`.

## Tareas de la fase 4 en el tablero

| Tarea | Estado | Nota                            |
| ----- | ------ | ------------------------------- |
| t026  | hecho  | CIT-01, CIT-02, CIT-03, CIT-34. |
| t027  | hecho  | CIT-05, CIT-06, CIT-07.         |
| t028  | hecho  | CIT-10, CIT-11, CIT-38.         |
| t029  | hecho  | CIT-21, CIT-22, CIT-23, CIT-24. |
| t030  | hecho  | CIT-09, CIT-28, CIT-30, CIT-36. |

## Fase 5 · Transversales y herramientas internas

| ID     | Estado    | Rama                         | PR  | Fecha      | Detalle                                                                                                                                                                                                                                                                                                                                            |
| ------ | --------- | ---------------------------- | --- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TRV-02 | hecho     | claude/project-thread-39avgz | #7  | 2026-12-21 | Inicio con «Para ti»: matches nuevos y likes por contestar de Citas, y quién de la gente que sigues ha publicado en Social. Hay un punto en la campana si hay avisos sin ver. Banco, Trabajo y Comida añadirán su fuente al llegar (D-93, D-95).                                                                                                   |
| TRV-04 | hecho     | claude/project-thread-39avgz | #7  | 2026-12-21 | Centro de avisos con los de Social, Citas y seguridad (sesiones nuevas), por día y con filtro por pilar. Respeta los interruptores de Notificaciones, salvo los avisos de seguridad. Al abrirlo quedan vistos. No guarda datos de los pilares (D-93). Faltan las notificaciones push, que necesitan proveedor.                                     |
| TRV-05 | en curso  | claude/project-thread-39avgz | #7  | 2026-12-21 | Búsqueda global de personas desde un solo campo. Lleva al perfil de Social o a un chat. Faltan restaurantes, ofertas y movimientos, que llegan con sus pilares (D-94).                                                                                                                                                                             |
| TRV-07 | hecho     | claude/project-thread-39avgz | #7  | 2026-12-21 | Denuncias de cuentas desde la app (motivos del diseño y bloqueo opcional en todo LUMEN) y reenvío de las de Social, Citas y mensajería a una cola única. Revisión automática con reglas que solo prioriza; decisiones humanas con retirada, restricción o cierre que ejecuta cada pilar.                                                           |
| TRV-08 | hecho     | claude/project-thread-39avgz | #7  | 2026-12-21 | Ayuda y soporte: casos con chat e historial (asunto, tema, estado y de quién es el turno), máximo 5 sin resolver, aviso de que soporte nunca pide códigos y aviso en el centro al contestar. En el panel, cola por espera, respuesta con nombre de pila y «Dar por resuelto», con acceso temporal de caso.                                         |
| TRV-10 | hecho     | claude/project-thread-39avgz | #7  | 2026-12-21 | Accesibilidad: alto contraste (textos secundarios y bordes al máximo), texto en negrita, reducir movimiento (sin animaciones ni vídeos que empiecen solos), subtítulos y transcripción automática de notas de voz. Tamaño del texto del sistema hasta 200 % (ya estaba). Las preferencias aún no se guardan con la cuenta.                         |
| TRV-11 | hecho     | claude/project-thread-39avgz | #7  | 2026-12-21 | Panel interno `apps/admin` con llave física: Resumen, Usuarios, Ficha con acceso temporal, Verificación, Moderación, Activación por fases (solo lectura) y Registro de accesos. Empresas, Fraude y Soporte, visibles como no disponibles (D-99).                                                                                                   |
| TRV-22 | hecho     | claude/project-thread-39avgz | #7  | 2026-12-21 | Colas de verificación y moderación con objetivo de respuesta y estado. Cada acción del personal queda en un registro encadenado que la base no deja cambiar (D-101). Fraude y soporte llegan con Banco y el centro de ayuda.                                                                                                                       |
| TRV-13 | hecho     | claude/project-thread-39avgz | #7  | 2026-12-21 | Invitaciones con tu enlace (lumen.app/i/<usuario>), copiar y compartir, y estado de cada una. Cuentan al verificarse la persona invitada: 5 € para cada parte, como mucho 20, que llegan a la cartera con Banco.                                                                                                                                   |
| TRV-15 | hecho     | claude/project-thread-39avgz | #7  | 2026-12-21 | Guías por pilar con preguntas frecuentes (cuenta y seguridad, Social y mensajes, Citas) y búsqueda sin tildes desde «¿En qué te ayudamos?». Solo salen las guías de los pilares compilados.                                                                                                                                                        |
| TRV-16 | hecho     | claude/project-thread-39avgz | #7  | 2026-12-21 | Información legal pública (también sin cuenta y en la web): términos, privacidad, cookies, accesibilidad, normas y comisiones como borradores de prueba, versión de la app, licencias de software libre (vodozemac, dryoc, libsodium…). Enlace desde el registro.                                                                                  |
| CUM-02 | hecho     | claude/project-thread-39avgz | #7  | 2026-12-21 | Motivos de cada decisión, «Tus denuncias», reclamación durante 6 meses resuelta por otra persona, datos de transparencia y canal de avisos de contenido ilegal: `POST /v1/illegal-content` y su formulario público en /legal/aviso (app y web, sin cuenta).                                                                                        |
| NUC-21 | hecho     | claude/project-thread-39avgz | #7  | 2026-12-21 | LUMEN Plus por niveles (Gratis, Plus y Plus Total) con primer mes gratis una vez, cancelación hasta fin de periodo y la hoja de pago. Cada compra la confirma la tienda del servidor (simulada, sin cobro). Plus da Plus en Citas y Plus Total, Premium; las ventajas de los demás pilares llegan con ellos.                                       |
| TRV-12 | hecho     | claude/project-thread-39avgz | #7  | 2026-12-21 | Analítica con consentimiento: pilar abierto, recorridos entre pilares, publicar, likes y matches, chats, soporte, Plus e invitaciones. Solo recuentos diarios anónimos (`@lumen/analytics`), uso de 7 días en el Resumen del panel. Sin el consentimiento no sale nada del móvil.                                                                  |
| TRV-17 | hecho     | claude/project-thread-39avgz | #7  | 2026-12-21 | Enlaces profundos `lumen://` y `https://lumen.app` a cualquier pantalla, con enlaces cortos `/u/<usuario>` y `/p/<id>`. Los de pago llevan a Inicio. Falta asociar el dominio al publicar (D-113).                                                                                                                                                 |
| TRV-03 | hecho     | claude/project-thread-39avgz | #7  | 2026-12-21 | Bandeja de Mensajería con selector Social, Citas y Trabajo, cada modo con sus conversaciones y solicitudes (hecho con la mensajería en la fase 2).                                                                                                                                                                                                 |
| TRV-06 | pendiente | claude/project-thread-39avgz | #7  | 2026-12-21 | Los accesos del plan (del match a la reserva, de la oferta a la nómina) necesitan Comida, Trabajo y Banco: van con los cruces de la fase 7. La analítica ya cuenta los recorridos entre pilares.                                                                                                                                                   |
| EMP-03 | en curso  | claude/project-thread-39avgz | #19 | 2026-12-22 | Analítica de la empresa en Trabajo: ofertas abiertas, candidaturas, contratos firmados y lo pagado en turnos. Las ventas y los pedidos de hoy de un restaurante salen en su panel (COM-28). Falta: histórico por semanas.                                                                                                                          |
| SOC-21 | hecho     | claude/project-thread-39avgz | #19 | 2026-12-22 | Etiquetar un restaurante de Comida o una oferta de Trabajo en una publicación, desde su ficha; el nombre lo pone el servidor y la etiqueta lleva a la ficha.                                                                                                                                                                                       |
| SOC-22 | en curso  | claude/project-thread-39avgz | #19 | 2026-12-22 | Eventos con invitados (solo quien te sigue), respuestas y bote común: cada aportación es un pago de la Cartera a quien organiza, idempotente. La invitación sale en el centro de avisos hasta que se contesta. Falta: devolver el bote al cancelar.                                                                                                |
| SOC-23 | en curso  | claude/project-thread-39avgz | #19 | 2026-12-22 | Las publicaciones con foto que etiquetan un restaurante se ven desde su ficha («Fotos en Social»). Falta: la puntuación dentro de la publicación.                                                                                                                                                                                                  |
| COM-36 | en curso  | claude/project-thread-39avgz | #19 | 2026-12-22 | Ticket de cada pedido, que se comparte como texto desde su seguimiento. Falta: factura con datos fiscales.                                                                                                                                                                                                                                         |
| BAN-07 | hecho     | claude/project-thread-39avgz | #19 | 2026-12-22 | Bloquear un comercio desde el detalle de un pago con tarjeta: sus próximos cobros se rechazan; lista para desbloquear en Tarjetas.                                                                                                                                                                                                                 |
| BAN-08 | hecho     | claude/project-thread-39avgz | #19 | 2026-12-22 | Suscripciones: cargos con tarjeta del mismo comercio e importe que se repiten cada semana o mes, con su coste al año y bloqueo del comercio (BAN-07).                                                                                                                                                                                              |
| BAN-18 | en curso  | claude/project-thread-39avgz | #19 | 2026-12-22 | El pago de un turno o nómina desde Trabajo consta como «Nómina» en las dos cuentas. Falta: nóminas de empleadores externos (llegan por IBAN).                                                                                                                                                                                                      |
| BAN-21 | en curso  | claude/project-thread-39avgz | #19 | 2026-12-22 | Cashback del 1 % de lo pagado en los pilares (Comida), neto de devoluciones, a las 72 h del cobro; se abona al pedirlo, una vez por cobro. Falta: recompensas por recomendación.                                                                                                                                                                   |
| BAN-33 | en curso  | claude/project-thread-39avgz | #19 | 2026-12-22 | Reclamar un cargo de tarjeta desde su detalle (motivo y texto), una vez por cargo y hasta 120 días; lista con estado. Falta: resolución por la entidad socia (sandbox no la simula).                                                                                                                                                               |
| BAN-40 | hecho     | claude/project-thread-39avgz | #19 | 2026-12-22 | Pagos programados a otra persona: con fecha, semanales o mensuales; se confirman en la hoja de pago, se cobran cada hora por el servidor con clave de operación, y un cobro fallido se marca y pasa a la fecha siguiente.                                                                                                                          |
| BAN-34 | hecho     | claude/project-thread-39avgz | #19 | 2026-12-22 | Aviso en el centro de cada cargo (tarjeta, compra en un pilar, recibo) y de cada ingreso que no viene de una persona (nómina, liquidación, devolución, cashback), con el importe y sin el comercio; lleva al detalle del movimiento. Los avisos push del sistema siguen pendientes del proveedor (fase 6).                                         |
| BAN-32 | en curso  | claude/project-thread-39avgz | #19 | 2026-12-22 | Parada de envíos por patrón de fraude: al cuarto destinatario nuevo en diez minutos no sale más dinero (pagos y transferencias) durante media hora o hasta que la persona pulse «He sido yo» en Banco; aviso en el centro. Solo mira a quién y cuándo se paga. Faltan más reglas (importe inusual, dispositivo nuevo) y la revisión por el equipo. |
| BAN-31 | hecho     | claude/project-thread-39avgz | #19 | 2026-12-22 | «¿Te llama LUMEN?»: soporte anuncia la llamada desde el caso (`POST v1/admin/support/cases/:id/call`) y la app lo confirma diez minutos en Banco; si no hay llamada anunciada, dice que es una suplantación y qué hacer.                                                                                                                           |
| BAN-39 | en curso  | claude/project-thread-39avgz | #19 | 2026-12-22 | Recibos domiciliados: ver quién pasa recibos, quitarle o devolverle el permiso y devolver un recibo en 8 semanas (una vez, tras confirmar). Los recibos de prueba salen del banco simulado; los reales llegarán con la entidad socia.                                                                                                              |
| COM-01 | en curso  | claude/project-thread-39avgz | #19 | 2026-12-22 | Portada personal de Comida (`GET v1/comida/home`): «Pide otra vez» (donde más ha pedido), «Para ti» (la cocina que más pide, en sitios nuevos), «Lo recomiendan» y «Descuento al reservar». Un módulo sin nada no se pinta. Falta adaptar a la ubicación: los restaurantes aún no tienen coordenadas.                                              |
| COM-08 | hecho     | claude/project-thread-39avgz | #19 | 2026-12-22 | Recomendar un restaurante a quienes me siguen (botón en la ficha) y ver en la portada qué recomiendan las personas a las que sigo, con su nombre. Social sabe a quién se sigue y Comida qué se recomienda: se cruzan en el servidor. Favoritos y reseñas siguen sin enseñarse a nadie.                                                             |
| COM-19 | hecho     | claude/project-thread-39avgz | #19 | 2026-12-22 | Descuento en la carta por reservar: lo fija quien gestiona el restaurante (0 a 30 %), se ve en la lista, la ficha y al reservar, y la reserva guarda el descuento del día en que se hizo. Se aplica en el restaurante; LUMEN no cobra la cuenta de la mesa.                                                                                        |
| COM-14 | en curso  | claude/project-thread-39avgz | #19 | 2026-12-22 | Pedido de grupo: una persona lo abre desde el carrito y comparte el enlace; cada cual añade su parte y la paga con su cuenta, todo va a la misma entrega y el envío se paga una vez, con la primera parte. Se ve quién ha pedido y cuánto, no qué platos. Falta repartir el envío entre todos y avisar al grupo cuando alguien se suma.            |
| COM-34 | en curso  | claude/project-thread-39avgz | #19 | 2026-12-22 | Seguimiento del reparto solo mientras el pedido está en camino: trazado restaurante–casa con el punto del repartidor y los minutos que faltan. El recorrido es una estimación por tiempos; el mapa con calles llegará con el reparto propio (COM-30).                                                                                              |
| CUM-07 | hecho     | claude/project-thread-39avgz | #7  | 2026-12-21 | Ninguna función habla como una IA ni genera contenido. Lo único automático, la transcripción de notas de voz en el móvil, se marca como «Transcripción automática». En Social, las publicaciones y cuentas de IA llevan su etiqueta (SOC-36). Revisar con cada función de IA nueva.                                                                |
| CUM-09 | hecho     | claude/project-thread-39avgz | #7  | 2026-12-21 | La hoja de pago de cada suscripción muestra el precio final con IVA, el cobro de hoy, el mensual y desde cuándo, y el derecho de desistimiento en 14 días desde Ayuda (D-115).                                                                                                                                                                     |
| CUM-12 | hecho     | claude/project-thread-39avgz | #7  | 2026-12-21 | Solo mayores de 18: se confirma al darse de alta y la verificación de identidad deja fuera a quien no lo es (estado «menor»). Citas vuelve a comprobar la edad con la fecha de nacimiento.                                                                                                                                                         |
| CUM-13 | hecho     | claude/project-thread-39avgz | #7  | 2026-12-21 | La app y el panel no usan cookies (la sesión va en el llavero o en el almacenamiento de la sesión). Analítica y comunicaciones comerciales empiezan apagadas y piden consentimiento previo (NUC-24).                                                                                                                                               |

## Tareas de la fase 5 en el tablero

| Tarea  | Estado | Nota                                                                                                            |
| ------ | ------ | --------------------------------------------------------------------------------------------------------------- |
| t031   | hecho  | TRV-02, TRV-04, TRV-05.                                                                                         |
| t032   | hecho  | TRV-07, TRV-11, TRV-22, CUM-02 (formulario web con TRV-16).                                                     |
| t033   | hecho  | TRV-08, TRV-10, TRV-15, TRV-16 y cierre de CUM-02.                                                              |
| t034   | hecho  | NUC-21, TRV-13 y compra de planes de Citas confirmada en el servidor.                                           |
| Cierre | hecho  | TRV-12, TRV-17, CUM-07, CUM-09, CUM-12, CUM-13. Puerta: recorridos de Social y Citas en `e2e/journeys` (D-116). |

## Fase 6 · Endurecimiento y versión de prueba

Estado de cada requisito SEC, con lo que falta, en `docs/SEGURIDAD.md`.

| ID     | Estado    | Rama                         | PR  | Fecha      | Detalle                                                                                                                                                                                                                                                      |
| ------ | --------- | ---------------------------- | --- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| SEC-01 | hecho     | claude/project-thread-39avgz | —   | 2026-12-21 | Un modelo de amenazas por funcionalidad en `security/threat-models/` (índice en su README), escrito antes de construirla y actualizado con cada cambio.                                                                                                      |
| SEC-03 | en curso  | claude/project-thread-39avgz | —   | 2026-12-21 | Fuzzing de todas las rutas del contrato OpenAPI con entradas hostiles en cada PR (`apps/server/src/security/fuzz.e2e.test.ts`): ningún 5xx ni detalles internos. Falta: análisis dinámico (OWASP ZAP, gratis) contra preproducción cuando exista el entorno. |
| SEC-05 | en curso  | claude/project-thread-39avgz | —   | 2026-12-21 | Tokens en Keychain/Keystore solo de este dispositivo, nada en logs ni notificaciones, «ver una vez» sin capturas, LUMEN borroso en la vista de apps de iOS. Falta: auditoría MASVS L2 del binario (MobSF, gratis) cuando haya compilación nativa.            |
| SEC-06 | pendiente | claude/project-thread-39avgz | —   | 2026-12-21 | — Falta: app Attest y Play Integrity: necesitan las cuentas de desarrollador de Apple (99 €/año) y Google (25 $).                                                                                                                                            |
| SEC-07 | pendiente | claude/project-thread-39avgz | —   | 2026-12-21 | El JavaScript va compilado a bytecode de Hermes (lo normal en Expo). Falta: ofuscación R8 y detección de depuración, hooking y emuladores en la compilación nativa.                                                                                          |
| SEC-08 | en curso  | claude/project-thread-39avgz | —   | 2026-12-21 | HSTS de dos años con preload, CSP estricta y `trust proxy` solo en producción. Falta: tLS 1.3 en el proxy de producción, certificate pinning en la app nativa y mTLS entre servicios.                                                                        |
| SEC-10 | hecho     | claude/project-thread-39avgz | —   | 2026-12-21 | Acceso de 15 minutos, refresco rotatorio de un solo uso marcado de forma atómica, reutilización = sesión cerrada, tokens guardados solo en este dispositivo. Falta: prueba de posesión de clave del dispositivo (DPoP) en una versión posterior.             |
| SEC-11 | hecho     | claude/project-thread-39avgz | —   | 2026-12-21 | Guardia global que exige sesión salvo rutas marcadas, y cada servicio comprueba que el objeto es de quien lo pide (pruebas e2e de acceso ajeno y fuzzing).                                                                                                   |
| SEC-13 | pendiente | claude/project-thread-39avgz | —   | 2026-12-21 | — Falta: cortafuegos y anti-DDoS del proveedor de entrada (Cloudflare tiene plan gratuito): necesita cuenta.                                                                                                                                                 |
| SEC-14 | en curso  | claude/project-thread-39avgz | —   | 2026-12-21 | Bloqueo de emergencia, aviso de sesiones nuevas, verificación de identidad para recuperar, límites de intentos. Falta: riesgo por operación y esperas tras cambios de seguridad, con Banco.                                                                  |
| SEC-16 | en curso  | claude/project-thread-39avgz | —   | 2026-12-21 | Secretos solo por variables de entorno, nunca en el repositorio (gitleaks), claves maestras separadas por módulo. Falta: gestor de secretos y HSM con rotación automática: servicio de pago del proveedor.                                                   |
| SEC-19 | no aplica | claude/project-thread-39avgz | —   | 2026-12-21 | No hay tarjetas en la versión pública. Falta: tokenización por la entidad socia, con Banco.                                                                                                                                                                  |
| SEC-20 | en curso  | claude/project-thread-39avgz | —   | 2026-12-21 | Bases separadas por módulo (identidad, mensajería, Social, Citas, moderación, personal, soporte, analítica) con su usuario. Falta: redes aisladas para identidad en producción.                                                                              |
| SEC-21 | hecho     | claude/project-thread-39avgz | —   | 2026-12-21 | Panel con llave física, roles mínimos, acceso temporal aprobado y justificado a los datos de una persona, y registro encadenado que no se puede editar.                                                                                                      |
| SEC-22 | en curso  | claude/project-thread-39avgz | —   | 2026-12-21 | Logs estructurados sin datos sensibles (redacción automática), registro encadenado del personal. Falta: sIEM y vigilancia 24/7: proveedor y personas.                                                                                                        |
| SEC-23 | en curso  | claude/project-thread-39avgz | —   | 2026-12-21 | Plan de respuesta en `security/playbooks/incidentes.md` con la notificación en 72 horas. Falta: guardias y simulacro trimestral: personas.                                                                                                                   |
| SEC-24 | pendiente | claude/project-thread-39avgz | —   | 2026-12-21 | El borrado y la restauración de cada módulo están separados por base. Falta: copias cifradas e inmutables con restauración probada en el proveedor de producción.                                                                                            |
| SEC-25 | pendiente | claude/project-thread-39avgz | —   | 2026-12-21 | — Falta: pentest externo antes del lanzamiento: de pago.                                                                                                                                                                                                     |
| SEC-26 | en curso  | claude/project-thread-39avgz | —   | 2026-12-21 | Política de divulgación responsable en `SECURITY.md` (es de fase V1). Falta: programa de recompensas público.                                                                                                                                                |
| SEC-27 | hecho     | claude/project-thread-39avgz | —   | 2026-12-21 | Plazos de corrección en `SECURITY.md`: críticas 24 horas, altas 7 días, medias 30 días; avisos de dependencias en el CI.                                                                                                                                     |
| SEC-28 | en curso  | claude/project-thread-39avgz | —   | 2026-12-21 | Imagen mínima del servidor con usuario sin privilegios, SBOM y análisis del contenedor en el CI. Falta: infraestructura como código y su análisis cuando se elija proveedor.                                                                                 |
| SEC-29 | no aplica | claude/project-thread-39avgz | —   | 2026-12-21 | No hay asistentes de IA; la regla 13 de AGENTS.md obliga a confirmar cualquier acción cuando lleguen. Falta: pruebas adversarias con el Asistente LUMEN.                                                                                                     |
| SEC-30 | hecho     | claude/project-thread-39avgz | —   | 2026-12-21 | Tope de 600 lecturas de perfiles, búsquedas y listas de seguidores por cuenta y hora, más los límites por sesión e IP.                                                                                                                                       |
| SEC-32 | hecho     | claude/project-thread-39avgz | —   | 2026-12-21 | Plazos por tipo de dato y borrado real cada hora: `docs/RETENCION.md`. Falta: plazos de moderación y soporte que fije el DPO.                                                                                                                                |
| SEC-33 | pendiente | claude/project-thread-39avgz | —   | 2026-12-21 | Hoy no hay proveedores reales: todo es local o simulado. Falta: evaluación y contrato de tratamiento con cada proveedor que se contrate.                                                                                                                     |
| SEC-34 | no aplica | claude/project-thread-39avgz | —   | 2026-12-21 | Es de fase V1. Falta: iSO 27001 y SOC 2 Tipo II.                                                                                                                                                                                                             |
| SEC-35 | pendiente | claude/project-thread-39avgz | —   | 2026-12-21 | Campeones de seguridad definidos por equipo en AGENTS.md. Falta: formación de las personas del equipo.                                                                                                                                                       |
| SEC-36 | hecho     | claude/project-thread-39avgz | —   | 2026-12-21 | El personal nunca ve ni cambia credenciales; el contacto solo con acceso temporal aprobado; recuperar la cuenta exige verificar la identidad con el proveedor, sin pasar por soporte.                                                                        |
| SEC-37 | hecho     | claude/project-thread-39avgz | —   | 2026-12-21 | Cada dependencia nueva se revisa (decisiones en `docs/DECISIONES.md`), SBOM por versión, osv-scanner y versiones exactas.                                                                                                                                    |
| SEC-39 | no aplica | claude/project-thread-39avgz | —   | 2026-12-21 | Hoy el servidor es un solo servicio, sin llamadas entre servicios. Falta: identidad por servicio con mTLS de corta duración si se separa.                                                                                                                    |

Estado de cada requisito NFR, con lo que falta y su coste, en `docs/RENDIMIENTO.md`.

| ID     | Estado   | Rama                         | PR  | Fecha      | Detalle                                                                                                                                        |
| ------ | -------- | ---------------------------- | --- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| NFR-03 | hecho    | claude/project-thread-39avgz | #9  | 2026-12-21 | Prueba de latencia y carga en `apps/server/src/performance`: p95 de 5 a 29 ms por ruta, sin fallos con 16 a la vez. Alerta `LatenciaAlta`.     |
| NFR-04 | en curso | claude/project-thread-39avgz | #9  | 2026-12-21 | Cada arranque se cuenta como rápido o lento en la analítica (con consentimiento). Falta: la cifra real en un iPhone (t038).                    |
| NFR-12 | hecho    | claude/project-thread-39avgz | #9  | 2026-12-21 | Métricas Prometheus por área en un puerto interno y alertas en `infra/observability/alerts.yml`.                                               |
| NFR-13 | hecho    | claude/project-thread-39avgz | #9  | 2026-12-21 | `pnpm design:check` en el CI: todo lo pulsable con rol y etiqueta.                                                                             |
| NFR-16 | hecho    | claude/project-thread-39avgz | #9  | 2026-12-21 | Copias cifradas de cada base y prueba de restauración que compara tablas y filas (`backup`, `backup:check`). Falta: programarlas al desplegar. |
| NFR-17 | en curso | claude/project-thread-39avgz | #9  | 2026-12-21 | JavaScript y recursos de 12 a 8,8 MB en iOS con presupuesto de 12 MB en `pillars:verify`. Falta: medir la parte nativa en Mac (t038).          |
| NFR-18 | en curso | claude/project-thread-39avgz | #9  | 2026-12-21 | «Ahorro de datos»: los vídeos no se descargan hasta pulsarlos. Falta: medir la batería en el iPhone (t038).                                    |
| NFR-19 | hecho    | claude/project-thread-39avgz | #9  | 2026-12-21 | iOS 16.4 o superior (Expo SDK 58, D-120) y Android 7 o superior.                                                                               |
| NFR-20 | hecho    | claude/project-thread-39avgz | #9  | 2026-12-21 | `pnpm web:perf`: LCP de 3,2 a 2,2 s e INP 32 ms con CPU ×4 y 4G; cifrado y llamadas se cargan solo donde hay chat.                             |
| NFR-21 | hecho    | claude/project-thread-39avgz | #9  | 2026-12-21 | `pnpm design:check` en el CI: sin colores ni fuentes escritos a mano.                                                                          |

## Tareas de la fase 6 en el tablero

| Tarea | Estado | Nota                                                                                                                                                                                                                                    |
| ----- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| t035  | hecho  | SEC-01 a SEC-39 revisados: lo que se puede programar sin coste, hecho; lo demás, con su coste en `docs/SEGURIDAD.md`.                                                                                                                   |
| t036  | hecho  | NFR-01 a NFR-21 medidos y corregidos; lo que necesita despliegue o el iPhone, con su coste en `docs/RENDIMIENTO.md`.                                                                                                                    |
| t037  | hecho  | `test` se compila con `LUMEN_PILLARS=social,citas`: binario sin los otros pilares (`pillars:verify`), servidor que rechaza sus rutas, CI que repite las pruebas así y textos que solo nombran los pilares compilados (`docs/RAMAS.md`). |

Guías de la fase: `docs/PROBAR.md` (probar en el iPhone sin coste) y `docs/LANZAMIENTO.md` (lo que habría que pagar para publicar).

## Fase 7 · Banco, Comida y el resto de pilares

Banco trabaja solo contra la entidad simulada: no hay dinero real. Modelo de amenazas en
`security/threat-models/banco.md`. Comida usa restaurantes sintéticos y simulados (D-132); su modelo
de amenazas está en `security/threat-models/comida.md`.

| ID     | Estado   | Rama                         | PR  | Fecha      | Detalle                                                                                                                                                                                                                  |
| ------ | -------- | ---------------------------- | --- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| BAN-01 | en curso | claude/project-thread-39avgz | #19 | 2026-12-21 | Abrir cuenta con IBAN de prueba tras verificar la identidad (`core/wallet`, D-130). Falta: entidad real.                                                                                                                 |
| BAN-02 | en curso | claude/project-thread-39avgz | #19 | 2026-12-21 | Saldo, cambio de la semana, movimientos con filtros y detalle con referencia. Falta: ahorro e inversiones.                                                                                                               |
| BAN-09 | en curso | claude/project-thread-39avgz | #19 | 2026-12-21 | Enviar y pedir dinero entre personas, con peticiones que se pagan, rechazan o cancelan. Falta: desde el chat (MSG-29).                                                                                                   |
| BAN-11 | en curso | claude/project-thread-39avgz | #19 | 2026-12-21 | Recargar con tarjeta o monedero simulados. Falta: por transferencia.                                                                                                                                                     |
| BAN-03 | en curso | claude/project-thread-39avgz | #19 | 2026-12-21 | Tarjeta virtual al instante con «Ver datos». Falta: añadirla al monedero del móvil (entidad real).                                                                                                                       |
| BAN-04 | en curso | claude/project-thread-39avgz | #19 | 2026-12-21 | Pedir la tarjeta física y activarla al llegar. Falta: envío real y PIN.                                                                                                                                                  |
| BAN-05 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-21 | Tarjetas desechables que se destruyen tras su primer pago (hasta 5 a la vez).                                                                                                                                            |
| BAN-06 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-21 | Congelar, límite mensual y pagos por internet, sin contacto, en el extranjero y en cajeros, aplicados al autorizar.                                                                                                      |
| BAN-13 | en curso | claude/project-thread-39avgz | #19 | 2026-12-21 | Huchas con objetivo: meter, sacar y cerrar. Falta: tarjetas o recibos vinculados.                                                                                                                                        |
| BAN-42 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-21 | Bloqueo de juego, contenido para adultos y criptoactivos por tarjeta.                                                                                                                                                    |
| BAN-44 | en curso | claude/project-thread-39avgz | #19 | 2026-12-21 | Retirada en cajeros como canal con su control. Falta: límite gratuito mensual y comisiones.                                                                                                                              |
| BAN-38 | en curso | claude/project-thread-39avgz | #19 | 2026-12-21 | Comida paga con la Cartera (`wallet.merchants`: cobrar y devolver). Falta: Citas y Trabajo.                                                                                                                              |
| BAN-10 | en curso | claude/project-thread-39avgz | #19 | 2026-12-22 | Transferir a un IBAN, ordinaria o inmediata, con beneficiarios recientes y validación del IBAN. Falta: SEPA real con la entidad.                                                                                         |
| BAN-12 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | Dividir un gasto a partes iguales: una petición por persona y lista de quién ha pagado.                                                                                                                                  |
| BAN-20 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | Resumen del mes por tipo de gasto y presupuesto mensual con aviso al 80 %.                                                                                                                                               |
| BAN-35 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | Extracto mensual con saldo inicial y final, que se comparte como texto.                                                                                                                                                  |
| BAN-45 | en curso | claude/project-thread-39avgz | #19 | 2026-12-22 | Pantalla de comisiones y garantías. Falta: los datos de la entidad real y del fondo de garantía.                                                                                                                         |
| MSG-29 | en curso | claude/project-thread-39avgz | #19 | 2026-12-22 | Desde un chat entre dos personas se envía y se pide dinero con la persona ya puesta; el pago se confirma en la hoja de pago de Banco. Falta: la burbuja del pago dentro de la conversación.                              |
| CIT-25 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | Planificador de cita desde un chat de Citas: sitios que recomiendan tus amistades, día y hora, y deja el mensaje escrito en el chat sin enviarlo.                                                                        |
| CIT-26 | en curso | claude/project-thread-39avgz | #19 | 2026-12-22 | Atajo a Comida desde el chat para reservar mesa o pedir. Falta: hacerlo sin salir de la conversación.                                                                                                                    |
| CIT-27 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | Dividir la cuenta desde el chat con la otra persona ya elegida.                                                                                                                                                          |
| TRV-06 | en curso | claude/project-thread-39avgz | #19 | 2026-12-22 | Atajos del chat a Banco y Comida y recorridos de extremo a extremo de Banco, Comida, Trabajo y cena de grupo (`e2e/journeys`). Falta: del match a la reserva.                                                            |
| COM-02 | en curso | claude/project-thread-39avgz | #19 | 2026-12-21 | Restaurantes con carta por secciones, horario, precio y dirección. Fotos de ambiente por cocina (D-145). Falta: fotos propias y restaurantes reales.                                                                     |
| COM-04 | en curso | claude/project-thread-39avgz | #19 | 2026-12-21 | Búsqueda por nombre o plato y filtros por cocina, dieta y forma de pedir. Orden por valoración, precio o rapidez. Falta: distancia y mapa.                                                                               |
| COM-10 | en curso | claude/project-thread-39avgz | #19 | 2026-12-21 | Carrito de un restaurante con cantidades y nota para la cocina por plato. Falta: opciones de plato.                                                                                                                      |
| COM-11 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-21 | Pedir para recoger, sin envío ni dirección.                                                                                                                                                                              |
| COM-12 | en curso | claude/project-thread-39avgz | #19 | 2026-12-21 | Estado, hora estimada y pasos del pedido, que se refrescan solos. Falta: reparto real y mapa (COM-30).                                                                                                                   |
| COM-23 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-21 | Alérgenos y trazas obligatorios en cada plato; «sin alérgenos declarados» si no hay.                                                                                                                                     |
| COM-24 | en curso | claude/project-thread-39avgz | #19 | 2026-12-21 | Pago con la Cartera por la hoja de pago. Falta: otra tarjeta.                                                                                                                                                            |
| COM-33 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-21 | Direcciones guardadas con instrucciones y entrega sin contacto.                                                                                                                                                          |
| COM-38 | en curso | claude/project-thread-39avgz | #19 | 2026-12-21 | Cancelación con lo que se devuelve a la vista antes de confirmar. Falta: reservas.                                                                                                                                       |
| COM-06 | en curso | claude/project-thread-39avgz | #19 | 2026-12-22 | Reseñas verificadas con estrellas y texto, media en la ficha y en la lista. Falta: fotos.                                                                                                                                |
| COM-07 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-23 | Favoritos y filtro «Guardados». Listas propias (`lists.ts`, migración 0008_listas, rutas `v1/comida/lists`): guardar locales desde la ficha y compartir la lista con un enlace que no dice de quién es.                  |
| COM-18 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | Reserva de mesa gratuita por aforo, confirmada al momento.                                                                                                                                                               |
| COM-26 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | Incidencia de un pedido entregado con reembolso a la cartera.                                                                                                                                                            |
| COM-27 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-21 | Repetir un pedido anterior desde la lista o el ticket.                                                                                                                                                                   |
| COM-31 | en curso | claude/project-thread-39avgz | #19 | 2026-12-23 | Cambiar y cancelar la reserva. Lista de espera de horas llenas (`waitlist.ts`, rutas `v1/comida/waitlist`): en «Reservas» sale «Hay sitio» cuando alguien cancela. Falta: aviso al centro cuando queda sitio.            |
| COM-32 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | Ocasión y notas para el restaurante en la reserva.                                                                                                                                                                       |
| TRA-01 | en curso | claude/project-thread-39avgz | #19 | 2026-12-22 | Perfil profesional propio del modo Trabajo: experiencia, formación, habilidades, idiomas y disponibilidad (`pillars/trabajo`, D-140). Falta: foto.                                                                       |
| TRA-02 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | CV en PDF que monta el servidor desde el perfil (sin librerías, en es/ca/en) y hasta cinco cartas guardadas para elegir al inscribirse.                                                                                  |
| TRA-03 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | Señal «Disponible para trabajar» en el perfil, visible para las empresas a las que te inscribes.                                                                                                                         |
| TRA-05 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | Búsqueda por texto, sector, provincia, jornada, contrato y salario mínimo.                                                                                                                                               |
| TRA-07 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-23 | Recomendadas por habilidades, sectores a los que ya te has inscrito y provincia. Búsquedas recientes guardadas solo en el móvil (`trabajo/recentSearches.ts`); se borran al cerrar sesión.                               |
| TRA-10 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | Candidatura rápida con el perfil, una sola por oferta.                                                                                                                                                                   |
| TRA-11 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | Número de inscritos en cada oferta.                                                                                                                                                                                      |
| TRA-12 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | Estados enviada, vista, en proceso, finalista y descartada; la empresa los mueve y la persona los ve.                                                                                                                    |
| TRA-13 | en curso | claude/project-thread-39avgz | #19 | 2026-12-22 | Búsquedas guardadas con contador de ofertas nuevas. Falta: aviso push.                                                                                                                                                   |
| TRA-15 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | Preguntas de opciones o abiertas, obligatorias al inscribirse.                                                                                                                                                           |
| TRA-16 | en curso | claude/project-thread-39avgz | #19 | 2026-12-22 | Publicar ofertas fijas, temporales o turnos desde la app. Con preguntas de respuesta libre para quien se inscribe. Falta: panel web.                                                                                     |
| TRA-20 | en curso | claude/project-thread-39avgz | #19 | 2026-12-22 | Insignia de empresa verificada y tiempo de respuesta. Falta: verificar desde el panel interno.                                                                                                                           |
| TRA-22 | en curso | claude/project-thread-39avgz | #19 | 2026-12-22 | Página de empresa con sus ofertas y su valoración. Falta: fotos.                                                                                                                                                         |
| TRA-24 | en curso | claude/project-thread-39avgz | #19 | 2026-12-23 | Turnos por horas: oferta de tipo turno, contrato con horas y total. El turno lleva su día (`jobs.shift_day`, migración 0004_turno) y se busca por día con la jornada «Por horas». Falta: hora de inicio y fin del turno. |
| TRA-26 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | Contrato digital: la empresa lo envía a una persona finalista y esta lo lee y lo firma en la app.                                                                                                                        |
| TRA-27 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | Pago del turno por la Cartera con hoja de pago e idempotencia (sandbox).                                                                                                                                                 |
| TRA-28 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | Valoración mutua tras un contrato firmado; media en la ficha de empresa y en el candidato.                                                                                                                               |
| TRA-33 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | Salario bruto y convenio obligatorios en el contrato y en la base de datos.                                                                                                                                              |
| TRA-36 | en curso | claude/project-thread-39avgz | #19 | 2026-12-22 | Filtro al publicar y denuncias que retiran la oferta. Falta: cola de revisión en el panel interno.                                                                                                                       |
| EMP-01 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | Empresas con roles propietario, gestor y empleado, comprobados en el servidor. El propietario suma y quita gestores y empleados por su usuario (pantalla Equipo).                                                        |
| EMP-08 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | Registro de quién hizo qué en la empresa, solo de altas.                                                                                                                                                                 |
| EMP-09 | hecho    | claude/project-thread-39avgz | #19 | 2026-12-22 | Crear o gestionar una empresa exige passkey (`PASSKEY_REQUIRED`); obligatorio en producción, `EMPLOYER_PASSKEY_REQUIRED` lo fuerza en otros entornos.                                                                    |

## Tareas de la fase 7 en el tablero

| Tarea | Estado   | Nota                                                                                                                                                                                                                              |
| ----- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| t040  | en curso | Primera entrega de Banco: cartera con libro de doble entrada, cuenta, movimientos, recargas, pagos y peticiones. Después, huchas y tarjetas con sus controles (D-131). Faltan transferencias, recibos, dividir gastos y lo demás. |
| t041  | en curso | Primera entrega de Comida (D-132): restaurantes, carta con alérgenos, carrito, pago con la Cartera, seguimiento, cancelación y direcciones. Faltan reservas, valoraciones, ofertas, panel de restaurante y reparto.               |

## Cómo comprobarlo

```sh
nvm use            # Node 24; Rust lo instala rustup con packages/crypto/rust/rust-toolchain.toml
corepack enable && pnpm install
pnpm check         # formato, lint, compilación, tipos, pruebas y pilares
docker compose up  # entorno local
pnpm --filter @lumen/mobile start   # app en Expo
```

| COM-28 | hecho | claude/project-thread-39avgz | #19 | 2026-12-22 | Restaurantes con dueño: alta con identidad verificada (máximo 3 por cuenta), carta con alérgenos obligatorios, quitar platos de la venta y panel con pedidos y reservas sin datos del cliente. El dueño puede rechazar un pedido que aún no ha salido de cocina, con devolución íntegra, y corregir un plato (nombre, precio, sección y alérgenos). El horario se cambia desde el panel. |
| EMP-05 | hecho | claude/project-thread-39avgz | #19 | 2026-12-22 | El dueño responde en público a las reseñas de su restaurante, cambia la respuesta o la quita; solo él puede. |
| TRA-29 | hecho | claude/project-thread-39avgz | #19 | 2026-12-22 | Una empresa de Trabajo se enlaza con un restaurante de la misma cuenta (lo comprueba el servidor en Comida) y sus ofertas abiertas salen en «Trabaja aquí» de la ficha. |
| COM-29 | hecho | claude/project-thread-39avgz | #19 | 2026-12-22 | Liquidaciones: el dueño cobra en su cuenta de Banco lo vendido en pedidos ya cerrados (24 h tras la entrega), sin el 10 % de comisión. Cada pedido entra en una sola liquidación y el ingreso es idempotente; la Cartera nunca liquida más de lo que hay en la cuenta de comercios. |
| EMP-04 | en curso | claude/project-thread-39avgz | #19 | 2026-12-22 | Factura de la comisión de LUMEN de cada liquidación, para compartir como texto. Falta: PDF con datos fiscales y facturas de suscripciones. |
| TRA-14 | en curso | claude/project-thread-39avgz | #19 | 2026-12-22 | La empresa abre un chat en modo Trabajo con la persona candidata cuando ya la ha pasado a «en proceso» o «finalista»; antes no recibe con quién hablar. Falta: que la persona vea de qué empresa y oferta le escriben. |

## Auditorías en tiempo real

Rondas de 10 minutos con cinco cuentas de prueba usando el servicio a la vez que Pau en su iPhone,
contra el servidor local. Sin pagos y sin Citas. Se repiten hasta que una ronda no encuentre nada.

### Ronda 1 (23-12-2026, 00:59 a 01:10, commit 8b5c014)

Cifras: 1.635 peticiones sin ningún 5xx; 46 de 46 accesos indebidos bloqueados; 50 de 50 entradas
inválidas rechazadas; una publicación llega al feed de quien sigue en 7 ms (p95 8 ms), una invitación
a un evento en 12 ms (p95 28 ms); 50 peticiones a la vez, p95 176 ms. Ruta más lenta: `GET
/v1/social/feed`, p95 151 ms.

| Id     | Gravedad | Pilar   | Hallazgo                                                                                    | Estado    | Arreglo                                                                                                |
| ------ | -------- | ------- | ------------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------ |
| AUD-01 | Baja     | Social  | Fotos de prueba antiguas dan 404 porque su archivo ya no está en el disco local.            | cerrado   | Datos de prueba del Mac, no del código; la app ya enseña un hueco con icono en vez de un bloque negro. |
| AUD-02 | Baja     | Trabajo | Borrar la carta de otra cuenta respondía 204 aunque no borraba.                             | hecho     | Responde 404 si no era suya.                                                                           |
| AUD-03 | Media    | Comida  | La sexta reserva o una hora llena daban el mismo error genérico de conflicto.               | hecho     | Códigos `RESERVATIONS_LIMIT` y `SLOT_FULL` con su texto.                                               |
| AUD-04 | Media    | Banco   | Enviar dinero a quien no tiene Banco decía «No encontrado».                                 | hecho     | La pantalla dice «Todavía no usa Banco» y qué hace falta.                                              |
| AUD-05 | Baja     | Comida  | Un restaurante de prueba sin descripción.                                                   | pendiente | Que el panel del dueño avise de lo que falta antes de publicar.                                        |
| AUD-06 | Baja     | Comida  | Reservar en un restaurante sin horas no ofrecía ninguna.                                    | cerrado   | La pantalla ya dice que no quedan mesas ese día; el dato venía del restaurante de prueba.              |
| AUD-07 | Baja     | Comida  | Sin pedidos, la portada personal solo enseñaba un módulo.                                   | hecho     | «Para ti» enseña los destacados a quien aún no ha pedido.                                              |
| AUD-08 | Media    | Núcleo  | Buscar personas solo encontraba por @usuario, no por nombre, aunque la pantalla lo ofrecía. | hecho     | La búsqueda mira también el nombre visible, sin distinguir mayúsculas.                                 |
| V33-1  | Media    | Social  | Al crear un evento, el pie tapaba el campo Hora con el teclado abierto.                     | hecho     | Día y hora van arriba.                                                                                 |
| V33-2  | Media    | Social  | Quien organiza no veía la respuesta de un invitado sin salir y volver.                      | hecho     | El detalle se refresca solo cada 10 s.                                                                 |
| V33-3  | Baja     | Común   | Las iniciales del avatar cogían signos («M(»).                                              | hecho     | Solo letras y cifras.                                                                                  |
| V33-4  | Baja     | Citas   | «Planear cita» enseñaba la barra de Comida.                                                 | hecho     | Sin barra, como el chat del que viene.                                                                 |
| V33-5  | Baja     | Comida  | El carrito desactivaba «Pagar» sin decir que faltaba la dirección.                          | hecho     | Lo dice.                                                                                               |

### Ronda 2 (23-12-2026, 01:50 a 02:01, servidor 85cce5a)

Cifras: 1.656 peticiones sin ningún 5xx; 33 de 33 accesos indebidos bloqueados; 68 de 68 entradas
inválidas rechazadas; 312 de 312 comprobaciones de coherencia; publicación en el feed de quien sigue
en 8 ms (p95 11 ms); 50 peticiones a la vez, p95 187 ms. No reaparece ningún hallazgo de la ronda 1.

| Id     | Gravedad | Pilar    | Hallazgo                                                                                          | Estado | Arreglo                                                                                                      |
| ------ | -------- | -------- | ------------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------ |
| AUD-09 | Alta     | Mensajes | Escribir a quien nunca ha abierto LUMEN en un móvil decía «No se ha enviado. Inténtalo de nuevo». | hecho  | Código `NO_DEVICES`: la app dice que esa persona aún no puede recibir mensajes cifrados y conserva el texto. |
| AUD-10 | Media    | Social   | La historia ocupaba tres cuartos del ancho, solo respondía dentro de la imagen y no pasaba sola.  | hecho  | Visor a pantalla completa, toda la pantalla responde, las fotos pasan solas cada 5 s y se pueden pausar.     |

Además, por petición de Pau («para la red social, básate en el proyecto Órbita»), Social toma de
Órbita el visor de historias, la portada con solo actividad y mensajes en la cabecera y la rejilla de
fotos de borde a borde con la marca de vídeo o carrusel.

### Ronda 3 (23-12-2026, 03:13 a 03:24, commit 743e53b)

Cinco cuentas y Pau a la vez. 2.388 peticiones, 0 errores 5xx, 26 de 26 accesos indebidos bloqueados,
60 de 60 entradas inválidas rechazadas, 50 peticiones a la vez con mediana de 136 ms (p95 189 ms).
Nada de las rondas 1 y 2 reaparece. Dos hallazgos leves:

| Id     | Gravedad | Zona    | Qué pasa                                                                                     | Estado | Arreglo                                                                                    |
| ------ | -------- | ------- | -------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------ |
| AUD-11 | Baja     | Comida  | Volver a recomendar un restaurante no lo subía en «Lo recomiendan tus amigos» ni a su autor. | hecho  | Recomendar de nuevo pone la marca al día; lo más reciente gana los empates y sale primero. |
| AUD-12 | Baja     | Trabajo | Inscrito en todas las ofertas, el bloque de recomendadas desaparecía sin explicación.        | hecho  | Texto «Ya te has inscrito en todas las ofertas. Te avisaremos de las nuevas.»              |

### Ronda 4 (23-12, 08:46–08:57, versión 65bd0b9)

Sin hallazgos nuevos: el ciclo de auditorías queda cerrado. 2.574 peticiones atendidas, 0 errores 5xx,
30 de 30 accesos indebidos bloqueados, 46 de 46 entradas inválidas rechazadas y 297 de 297
comprobaciones de sincronía correctas; con 50 peticiones a la vez, 0 fallos y 191 ms la más lenta.
Nada de las rondas 1 a 3 reaparece. La nota automática «no me recomienda ninguna oferta» no es un
fallo: la cuenta ya estaba inscrita en todas y la app lo dice. AUD-05 (t048) se cierra después: el
panel del dueño avisa de lo que falta en la ficha (descripción, carta, plazas de comedor) con el campo
`missing` del panel.

### Segunda serie, ciclo 1 (23-12, 13:40–13:52, beta 900b7a9)

Pau, 23-12 (13:36): otra auditoría con cinco cuentas, hasta cinco ciclos de informe, mejoras y
vuelta a auditar, ahora también con mejoras propuestas como usuarios. 2.860 peticiones, 0 errores
5xx, 109 de 109 accesos indebidos bloqueados, 122 de 122 entradas inválidas rechazadas, sincronía
60 de 60 y p95 de 212 ms con 50 peticiones a la vez.

| Id     | Gravedad | Zona     | Qué pasa                                                                      | Estado   | Arreglo                                                                                                                                |
| ------ | -------- | -------- | ----------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| AUD-13 | Alta     | Trabajo  | «Mis empresas» quedaba tapado por el pie «Guardar» del perfil y no respondía. | hecho    | Botón «Mis empresas» en la cabecera de Trabajo y el bloque «Contratar» arriba del perfil.                                              |
| AUD-14 | Media    | Inicio   | Pasar el dedo por la tarjeta «Para ti» abría el feed de Social.               | hecho    | La tarjeta ya no es un botón: dice de quién es, enseña el texto y solo «Abrir Para ti» la abre; ocupa menos.                           |
| AUD-15 | Media    | Comida   | Borrar la espera de otra persona respondía 204 sin borrar nada.               | hecho    | Responde 404, igual que una que no existe.                                                                                             |
| AUD-16 | Media    | Banco    | La fila de un movimiento no decía el importe al lector de pantalla.           | hecho    | `ListItem` suma el importe a su etiqueta.                                                                                              |
| AUD-17 | Baja     | Social   | «Tu historia» enseñaba las iniciales «TH».                                    | hecho    | Iniciales de la persona.                                                                                                               |
| AUD-18 | Baja     | Trabajo  | Sin recomendadas y sin explicación cuando nada encaja con el perfil.          | hecho    | Texto que invita a completar el perfil.                                                                                                |
| AUD-19 | Baja     | Mensajes | Un grupo sin nombre salía sin título propio.                                  | hecho    | «Grupo sin nombre».                                                                                                                    |
| AUD-20 | Baja     | Trabajo  | Al quitar a un empleado se hablaba de accesos que nunca tuvo.                 | hecho    | Texto propio para el rol empleado.                                                                                                     |
| AUD-21 | Baja     | Trabajo  | Las rutas de empresa respondían 403 a quien no es miembro.                    | hecho    | 404: la empresa no existe para quien no es del equipo.                                                                                 |
| AUD-22 | Baja     | Trabajo  | Las pastillas de rol del equipo se salían de la pantalla.                     | hecho    | Roles en lista; por defecto «Empleado».                                                                                                |
| AUD-23 | Revisar  | Online   | Confirmar `EMPLOYER_PASSKEY_REQUIRED=true` en el servidor online.             | aplazado | Online corre como versión de prueba y no la exige: las passkeys necesitan dominio asociado (D-21). Requisito de lanzamiento, no fallo. |

Mejoras de este ciclo aplicadas: MEJ-01 (entrada a empresas), MEJ-03 (tarjeta «Para ti»), MEJ-04
(«Avisarme cuando haya ofertas» en una búsqueda vacía), MEJ-05 (roles), MEJ-07 (Reservas: próximas,
lista de espera, anteriores y canceladas, con «Reservar otra vez») y MEJ-09 (en la bandeja, «Ayer»
o el día en vez de una hora suelta). También MEJ-02 (portada de Banco: movimientos bajo el saldo y el resto en «Más servicios», sin repetir Tarjetas y Huchas), MEJ-11 (Ajustes explica «Modos y privacidad» y «Centro de privacidad»), MEJ-12 descartada (Pau pidió las historias en Inicio) y MEJ-13 (icono de hucha y de recarga en los movimientos). Y MEJ-06: Trabajo y Comida ya aportan avisos al centro (`pillars/trabajo/src/center.ts`: cambio de estado de una candidatura; `pillars/comida/src/center.ts`: hay sitio en una hora que se esperaba, que cierra el aviso pendiente de COM-31), con su filtro en Notificaciones. Quedan: MEJ-08, 10, 14 y 15.

### Segunda serie, ciclo 2 (23-12, 14:19–14:35, rama en 820bb90)

2.965 peticiones, 0 errores 5xx, 151 de 151 accesos indebidos bloqueados (las rutas de empresa ajena
ya dan 404), 115 de 115 entradas inválidas rechazadas, 639 de 639 comprobaciones de coherencia,
sincronía 49 de 49 y p95 de 170 ms con 50 peticiones a la vez. Diez de los once arreglos del ciclo 1
quedan confirmados; el de Inicio (AUD-14) quedaba a medias y pasa a ser AUD-24.

| Id     | Gravedad | Zona    | Qué pasa                                                             | Estado | Arreglo                                                                                                                                                                                                                   |
| ------ | -------- | ------- | -------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AUD-24 | Media    | Inicio  | Llegar al final abría «Para ti» sola y la tarjeta no se veía entera. | hecho  | Llegar al final ya no abre nada: se abre con el botón de la tarjeta o tirando más allá del final, con la tarjeta entera a la vista (`useOnScreenPull`). Se mantiene la apertura al seguir bajando que pidió Pau el 22-12. |
| AUD-25 | Baja     | Trabajo | Con lector de pantalla no se podía borrar una alerta.                | hecho  | La papelera va fuera de la fila, como botón propio.                                                                                                                                                                       |
| AUD-26 | Baja     | Trabajo | El texto de Alertas vacía hablaba de un botón con otro nombre.       | hecho  | Texto con los dos nombres reales.                                                                                                                                                                                         |
| AUD-27 | Baja     | Comida  | Buscar «vegan» no encontraba los locales con platos veganos.         | hecho  | El buscador también compara con el principio de cada dieta.                                                                                                                                                               |
| AUD-28 | Baja     | Trabajo | Una candidatura a una oferta cerrada no lo decía.                    | hecho  | Etiqueta «Oferta cerrada».                                                                                                                                                                                                |
| AUD-29 | Baja     | Trabajo | Los roles del equipo no decían su estado al lector de pantalla.      | hecho  | `ListItem` marca también `selected`.                                                                                                                                                                                      |

Mejoras aplicadas: MEJ-16 (texto de recomendadas), MEJ-17 (Inicio abre «Para ti» solo con un tirón más allá del final), MEJ-18
(«Elige una hora» en el botón de reservar), MEJ-19 («Contratar» con texto en la cabecera de Trabajo) y
MEJ-21 («Guardar» del perfil profesional solo con cambios). Queda MEJ-20 (borrar la búsqueda y
filtro de provincia) y, de antes, MEJ-08, 10 y 14.

### Segunda serie, ciclo 3 (23-12, 14:39–14:55, rama en c90d94f)

3.206 peticiones, 0 errores 5xx, 213 de 213 accesos indebidos bloqueados, 129 de 129 entradas
inválidas rechazadas, 783 de 783 comprobaciones de coherencia, sincronía 81 de 81 (los avisos nuevos
de Trabajo y Comida llegan en unos 15 ms) y p95 de 212 ms con 50 peticiones a la vez. Todos los
arreglos del ciclo 2 quedan confirmados. Ningún fallo funcional; seis de presentación:

| Id     | Gravedad | Zona    | Qué pasa                                                       | Estado    | Arreglo                                                                                                   |
| ------ | -------- | ------- | -------------------------------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------- |
| AUD-30 | Media    | Trabajo | El panel de empresa mezclaba ofertas abiertas y cerradas.      | hecho     | Dos bloques con su cuenta, «Ofertas abiertas» y «Ofertas cerradas», y el estado en la etiqueta accesible. |
| AUD-31 | Baja     | Común   | Los buscadores en píldora leen el texto de ejemplo como valor. | pendiente | Es como iOS lee un campo sin etiqueta visible; pide rediseñar el campo.                                   |
| AUD-32 | Baja     | Social  | Una categoría vacía de Explorar enseñaba el texto genérico.    | hecho     | «Aún no hay nada de X» y la salida a otra categoría.                                                      |
| AUD-33 | Baja     | Banco   | Iconos repetidos (hucha, calendario).                          | pendiente | El juego de iconos es generado y no tiene más formas.                                                     |
| AUD-34 | Baja     | Social  | En Crear, «Siguiente» y el selector quedan algo descolocados.  | pendiente | Por ver en simulador.                                                                                     |
| AUD-35 | Baja     | Social  | «Tu historia» se pinta distinto en Inicio y en Social.         | pendiente | Diferencia entre la piel de Órbita y la de LUMEN.                                                         |

Propuestas sin aplicar: MEJ-22 (abrir «Para ti» dentro de Inicio y con aviso «Suelta para abrir»),
MEJ-23 (el registro de la empresa con el nombre del candidato: se deja, porque guardaría su nombre
después de darse de baja), MEJ-24 (chat por el canal de tiempo real), MEJ-25 (buscar en las guías de
Ayuda), MEJ-26 (portada de Comida) y MEJ-27 (agrupar comentarios en Notificaciones).

### Segunda serie, ciclo 4 (23-12, 14:57–15:20, rama en 79c1fb1)

Ciclo centrado en accesibilidad, idiomas, Ajustes y búsqueda. 3.168 peticiones, 0 errores 5xx, 148
de 148 accesos indebidos bloqueados, 164 de 164 entradas inválidas rechazadas, 741 de 741
comprobaciones de coherencia, sincronía 83 de 83 y p95 de 223 ms con 50 peticiones a la vez.

| Id     | Gravedad | Zona     | Qué pasa                                                                | Estado    | Arreglo                                                                                             |
| ------ | -------- | -------- | ----------------------------------------------------------------------- | --------- | --------------------------------------------------------------------------------------------------- |
| AUD-34 | Baja     | Social   | En Crear, «Siguiente» quedaba alto y el selector pegado a la izquierda. | hecho     | Botón centrado en la cabecera y `ModeSwitcher` con `centered`.                                      |
| AUD-36 | Media    | Trabajo  | El bloque de abiertas del panel decía «1 oferta abierta».               | hecho     | Choque de claves con el plural de la ficha de empresa: claves nuevas `openOffers` y `closedOffers`. |
| AUD-37 | Media    | Búsqueda | La búsqueda global solo encontraba personas.                            | hecho     | Trabajo y Comida aportan sus resultados (`pillars/*/SearchResults.tsx`, `shell/useSearchResults`).  |
| AUD-38 | Media    | Común    | Con texto muy grande, el buscador se llenaba con su propio texto.       | hecho     | Tope de escala en `TextField`.                                                                      |
| AUD-39 | Baja     | Común    | El avatar dice «verificado» también en catalán e inglés.                | pendiente | `@lumen/ui` no lleva textos: pide pasarle la etiqueta desde la app.                                 |
| AUD-40 | Baja     | Inicio   | «La teva història» se cortaba.                                          | hecho     | Dos líneas centradas.                                                                               |
| AUD-41 | Baja     | Común    | El lector no dice el dato de la derecha en algunas filas.               | pendiente | Hay que dar etiqueta a cada fila con insignia; hecho en el panel de empresa.                        |
| AUD-42 | Baja     | Trabajo  | «Contratar» se leía «Mis empresas».                                     | hecho     | Misma etiqueta visible y leída.                                                                     |
| AUD-43 | Baja     | Ajustes  | Un toque justo encima de la barra inferior no respondió (una vez).      | pendiente | Sin confirmar.                                                                                      |
| AUD-44 | Baja     | Idiomas  | Tres textos en castellano dentro del catalán.                           | hecho     | Traducidos.                                                                                         |

Mejora aplicada: MEJ-28 (botón «Para ti» en una categoría vacía de Explorar). Propuestas sin aplicar:
MEJ-29 a MEJ-33 (permisos y consentimientos con interruptores, textos de Seguridad, iconos de
Privacidad, plegar ofertas cerradas, chat en tiempo real).

### Segunda serie, ciclo 5 (23-12, 15:10–15:35, rama en 67f1db3)

3.018 peticiones, 0 errores 5xx, 171 de 171 accesos indebidos bloqueados, 171 de 171 entradas
inválidas rechazadas, sin sobreventa en tres carreras de reservas y p95 de 180 ms con 50 peticiones a
la vez. Los ocho arreglos del ciclo 4 quedan confirmados. Lo nuevo está solo en la búsqueda recién
ampliada:

| Id     | Gravedad | Zona     | Qué pasa                                                 | Estado | Arreglo                                                                    |
| ------ | -------- | -------- | -------------------------------------------------------- | ------ | -------------------------------------------------------------------------- |
| AUD-46 | Media    | Búsqueda | El campo seguía diciendo «Busca personas…» y se cortaba. | hecho  | «Busca personas, ofertas y locales».                                       |
| AUD-47 | Media    | Búsqueda | Sin coincidencias, la pantalla quedaba en blanco.        | hecho  | Un único «Sin resultados» cuando personas, ofertas y locales salen vacíos. |
| AUD-48 | Baja     | Búsqueda | Los minutos de un local no coincidían con su ficha.      | hecho  | Mismo tiempo que la ficha (a domicilio).                                   |

### Segunda serie: resumen de los cinco ciclos

| Ciclo | Peticiones | 5xx | Accesos indebidos bloqueados | Fallos nuevos | Mejoras nuevas |
| ----- | ---------- | --- | ---------------------------- | ------------- | -------------- |
| 1     | 2.860      | 0   | 109 de 109                   | 11            | 15             |
| 2     | 2.965      | 0   | 151 de 151                   | 6             | 6              |
| 3     | 3.206      | 0   | 213 de 213                   | 6             | 6              |
| 4     | 3.168      | 0   | 148 de 148                   | 9             | 6              |
| 5     | 3.018      | 0   | 171 de 171                   | 3             | 4              |
| Total | 15.217     | 0   | 792 de 792                   | 35            | 37             |

Corregidos 29 de los 35 fallos. Abiertos, todos de presentación o de lector de pantalla: AUD-31
(buscadores en píldora), AUD-33 (iconos repetidos en Banco), AUD-35 («Tu historia» distinta en Inicio
y Social), AUD-39 («verificado» sin traducir en el avatar), AUD-41 (dato de la derecha en algunas
filas) y AUD-43 (un toque sin respuesta, sin confirmar). AUD-23 queda como requisito de lanzamiento.

Propuestas para decidir, por importancia: MEJ-08 (Social: juntar las tres filas de navegación),
MEJ-22 (abrir «Para ti» dentro de Inicio con aviso «Suelta para abrir»), chat en tiempo real en vez
de por sondeo (MEJ-24, 33 y 37; hoy tarda entre 0,5 y 2,9 s), MEJ-10 y MEJ-13 (iconos de Banco),
MEJ-29 a MEJ-32 (permisos y consentimientos con interruptores, textos de Seguridad y Privacidad,
plegar ofertas cerradas) y MEJ-34 a MEJ-36 (orden y «Ver todos» en la búsqueda, renovar la fecha al
volver a recomendar). No cubierto: iPhone SE, alta e inicio de sesión y Citas en pantalla.

### Segunda serie: fallos que quedaban abiertos (23-12, tarde)

| Id     | Estado    | Arreglo                                                                                                     |
| ------ | --------- | ----------------------------------------------------------------------------------------------------------- |
| AUD-31 | hecho     | El texto de ejemplo de un buscador en píldora se pinta encima, oculto al lector, y ya no se lee dos veces.  |
| AUD-33 | hecho     | Iconos nuevos `hucha`, `reloj` y `recibo` para Huchas, Pagos programados y Recibos.                         |
| AUD-35 | hecho     | «Tu historia» es igual en Inicio y en Social: la cara de la persona con el «+» en la esquina.               |
| AUD-39 | hecho     | `UiLabelsProvider` pasa a `@lumen/ui` los textos que dice al lector en el idioma de la app.                 |
| AUD-41 | hecho     | Una fila con dato a la derecha no fija etiqueta: el lector lee toda la fila.                                |
| AUD-43 | explicado | La franja de 17 pt sobre la cápsula es el margen de la propia barra: no hay contenido debajo. No se cambia. |

Chat en tiempo real (MEJ-24, 33 y 37): la app ya recibía los mensajes por el canal de tiempo real
(`/v1/messaging/stream`); la espera de 0,5 a 2,9 s que midió la auditoría era de la herramienta de
auditoría, que consulta por HTTP. Lo que faltaba era que el canal aguantase: el servidor comprueba
cada 25 s que el otro lado sigue ahí (y así un proxy no lo corta por inactividad) y la app, al volver
a primer plano, descarga lo pendiente y rehace la conexión si el sistema la cerró. Sin coste: es la
misma conexión en el mismo servidor.

### Tercera serie de auditorías (23-12, tarde): seguridad, velocidad y diseño

Ciclo 1 (559aa8f, servidor local): 3.062 peticiones, 0 errores 5xx, 107/107 accesos ajenos bloqueados,
182/182 entradas inválidas rechazadas, ninguna ruta con p95 por encima de 300 ms (la más lenta,
`/v1/home`, 220 ms con carga y 8 a 23 ms en reposo), 50 peticiones a la vez en 243 ms. Arranque de la
app hasta ver Inicio: 1,3 s; memoria estable en unos 200 MB; consola sin errores.

| Id     | Gravedad | Qué pasa                                                      | Estado    | Arreglo                                                                       |
| ------ | -------- | ------------------------------------------------------------- | --------- | ----------------------------------------------------------------------------- |
| AUD-49 | Baja     | Franja sobre la cápsula de la barra inferior que no responde. | explicado | Es el margen de la barra (AUD-43).                                            |
| AUD-50 | Baja     | Al arrancar se descargaban dos veces los mensajes pendientes. | hecho     | El canal se abre antes del arranque y su aviso inicial no repite la descarga. |
| AUD-51 | Baja     | El 429 no llevaba la cabecera estándar `Retry-After`.         | hecho     | El filtro de errores la añade.                                                |
| MEJ-38 | Mejora   | Títulos de sección distintos en Comida.                       | hecho     | Pedidos y la carta usan `ListSection`.                                        |
| MEJ-39 | Mejora   | Candidaturas sin encabezado bajo Contratos.                   | hecho     | Título «Candidaturas».                                                        |
| MEJ-40 | Mejora   | Campo de varias líneas con una sola línea de alto.            | hecho     | `TextField multiline` nace con dos alturas.                                   |
| MEJ-41 | Mejora   | El 400 de JSON roto no llevaba `requestId`.                   | hecho     | Se le da uno.                                                                 |
| MEJ-42 | Mejora   | `/v1/home` es la ruta más lenta con carga.                    | sin tocar | Ya consulta en paralelo; dentro del objetivo.                                 |
| MEJ-43 | Mejora   | Un 401 y una renovación cada 15 minutos.                      | sin tocar | Coste mínimo; propuesta.                                                      |

Ciclo 2 (930b783): 4.804 peticiones, 0 errores 5xx, 125/125 accesos ajenos bloqueados, 187/187
entradas inválidas rechazadas, ninguna ruta con p95 por encima de 300 ms.

| Id     | Gravedad | Qué pasa                                                                                  | Estado    | Arreglo                                                                        |
| ------ | -------- | ----------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------ |
| AUD-50 | Baja     | Seguía la descarga doble al arrancar.                                                     | hecho     | Un solo arranque de mensajería por cuenta (`acquire` en `messaging/state.ts`). |
| MEJ-41 | Mejora   | El 400 de JSON roto seguía sin `requestId`.                                               | hecho     | Lo pone también el filtro de errores de Nest.                                  |
| AUD-52 | Media    | Una recomendación nueva no salía en «Lo recomiendan» si había seis locales con más votos. | hecho     | La más reciente siempre entra.                                                 |
| AUD-53 | Media    | No había «Cerrar sesión».                                                                 | hecho     | Botón al final de Ajustes; cierra la sesión en el servidor y borra el móvil.   |
| AUD-54 | Baja     | Con letra muy grande un título se partía a media palabra.                                 | hecho     | El título encoge antes de partirse.                                            |
| AUD-55 | Baja     | Con letra muy grande «Ordenar: …» se sale por la derecha.                                 | pendiente |                                                                                |
| AUD-56 | Media    | Social sin conexión: solo un texto rojo.                                                  | hecho     | Estado de error común con «Reintentar».                                        |
| AUD-57 | Baja     | «Reintentar» de Comida no recargaba todos los módulos.                                    | hecho     | Cada carga se reintenta sola.                                                  |
| AUD-58 | Baja     | Las portadas no se recuperaban solas al volver la conexión.                               | hecho     | `useRetryWhile`: reintentos con espera creciente mientras no hay red.          |
| MEJ-48 | Mejora   | Publicar oferta terminaba en «Guardar».                                                   | hecho     | «Publicar oferta».                                                             |
| MEJ-54 | Mejora   | Compositor del chat de soporte con doble altura.                                          | hecho     | `TextField compact`.                                                           |

Propuestas sin aplicar: MEJ-44 (aviso común «sin conexión» conservando datos), MEJ-45, MEJ-46 (dos
estilos de cabecera secundaria), MEJ-47 (Plus solo habla de Citas), MEJ-49, MEJ-50, MEJ-51 (ya es el
botón principal), MEJ-52 (rol de pestaña), MEJ-53.

Ciclo 3 (bab978e): 3.092 peticiones, 0 errores 5xx, 74/74 accesos ajenos bloqueados, ninguna ruta
con p95 por encima de 300 ms.

| Id        | Gravedad | Qué pasa                                                    | Estado    | Arreglo                                                                             |
| --------- | -------- | ----------------------------------------------------------- | --------- | ----------------------------------------------------------------------------------- |
| AUD-59    | Alta     | Abierta sin conexión, la mensajería no arrancaba nunca.     | hecho     | El arranque se reintenta con esperas crecientes y la cuenta se vuelve a pedir sola. |
| AUD-60    | Media    | Una reserva próxima podía no salir entre muchas canceladas. | hecho     | Las próximas van primero; el historial rellena el resto.                            |
| AUD-61    | Baja     | Una publicación editada no se marca como editada.           | pendiente | Propuesta.                                                                          |
| AUD-62    | Baja     | Sin conexión «Tu historia» mostraba «TH».                   | hecho     | La cuenta se reintenta sola.                                                        |
| AUD-50    | Baja     | Seguía una segunda descarga al conectar el canal.           | hecho     | La primera descarga la pide el canal al conectar.                                   |
| AUD-57/58 | Baja     | Solo Social se recuperaba solo.                             | hecho     | El ciclo de reintentos ya no depende de que la pantalla se pinte y la espera crece. |
| MEJ-55    | Mejora   | La hoja de confirmación no tenía «Cancelar».                | hecho     | Botón «Cancelar».                                                                   |

Propuestas sin aplicar: MEJ-56 (fondo de hojas), MEJ-57, MEJ-58, MEJ-60 (reintentos del cliente),
MEJ-61.

Ciclo 4 (5847c6f): 3.234 peticiones, 0 errores 5xx, 167/167 accesos ajenos bloqueados, ninguna ruta
con p95 por encima de 300 ms. Todos los arreglos del ciclo 3 confirmados y ninguna regresión. Un único
fallo nuevo, leve: AUD-63 (con letra muy grande las etiquetas de las tarjetas de Comida se cortaban;
hecho: `Badge` con altura mínima en vez de fija). Siguen como propuesta AUD-61, MEJ-56 a 58 y MEJ-60
a 63.

Ciclo 5 (ad83447): 3.183 peticiones, 0 errores 5xx, 133/133 accesos ajenos bloqueados, 16/16 chats
entregados, ninguna ruta con p95 por encima de 300 ms, sin regresiones.

| Id     | Gravedad | Qué pasa                                                                                                           | Estado      | Arreglo                                                                                             |
| ------ | -------- | ------------------------------------------------------------------------------------------------------------------ | ----------- | --------------------------------------------------------------------------------------------------- |
| AUD-64 | Alta     | El primer mensaje de un contacto tras cambiar de identidad se perdía: se confirmaba al servidor sin poder abrirlo. | hecho       | El cliente no confirma lo que no puede abrir por identidad nueva; al aceptar se descarga y se abre. |
| AUD-65 | Media    | Un dispositivo nuevo con otro número se acepta sin aviso; solo avisa si reutiliza el número.                       | por decidir | Cambia cuándo se enseña el aviso de seguridad: propuesta para Pau.                                  |
| AUD-66 | Baja     | El aviso de identidad no aparecía ni se iba con el chat abierto.                                                   | hecho       | El campo de escribir se suscribe a los cambios (`useMessagingVersion`).                             |

Propuestas: MEJ-64 (estado «Entregado»), MEJ-65 (borrar el dispositivo de mensajería al cerrar
sesión).

Resumen de la tercera serie: 17.375 peticiones en cinco ciclos, 0 errores 5xx, 606 accesos a datos
ajenos intentados y bloqueados, ninguna ruta por encima de 300 ms de p95. 18 fallos (2 altos, 5
medios, 11 leves): 15 corregidos, AUD-49 explicado, AUD-55 y AUD-61 pendientes y AUD-65 por decidir.

### Cuarta serie de auditorías (23-12, noche): diez ciclos de interfaz, seguridad y usabilidad

Ciclo 1 (30c3812; teclado en pantalla, soporte y usabilidad): 3.309 peticiones, 0 errores 5xx, 136/136
accesos ajenos bloqueados, ninguna ruta con p95 por encima de 300 ms.

| Id     | Gravedad | Qué pasa                                                              | Estado    | Arreglo                                                                                            |
| ------ | -------- | --------------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------- |
| AUD-55 | Baja     | «Ordenar» de Comida se salía con la letra al máximo.                  | hecho     | El botón pequeño crece menos y el título de sección cede sitio.                                    |
| AUD-67 | Media    | El campo de escribir del chat crecía sin límite y recortaba el texto. | hecho     | Tope de altura y esquinas rectas con varias líneas.                                                |
| AUD-68 | Media    | La respuesta de soporte no aparecía con el caso abierto.              | hecho     | El caso se vuelve a leer cada 8 s.                                                                 |
| AUD-69 | Baja     | El caso no bajaba al último mensaje.                                  | hecho     | `followEnd`.                                                                                       |
| AUD-70 | Baja     | En «Hablar con soporte» el teclado deja el texto tras el pie.         | hecho     | Al salir el teclado, `Screen` sube el campo enfocado a la vista.                                   |
| AUD-71 | Baja     | En Reservar la ayuda del último campo queda cortada por el pie.       | hecho     | Confirmado en el ciclo 2.                                                                          |
| AUD-72 | Baja     | En la hoja de inscripción el botón queda recortado con teclado.       | hecho     | La hoja deja menos fondo libre con el teclado abierto.                                             |
| AUD-73 | Baja     | VoiceOver leía «persona.. 14,50 €».                                   | hecho     | La etiqueta no dobla el punto.                                                                     |
| AUD-74 | Baja     | «Añade un comentario» se leía como texto escrito.                     | hecho     | Texto de ejemplo pintado encima, oculto al lector.                                                 |
| AUD-75 | Baja     | Primera petición de `/v1/comida/home` lenta (arranque en frío).       | sin tocar |                                                                                                    |
| AUD-61 | Baja     | Publicación editada sin marca.                                        | aplazado  | Cambia el contrato de la publicación: la app instalada dejaría de leer el feed hasta actualizarla. |

Ciclo 2 (59c8e05; Social y Mensajes): 3.474 peticiones, 0 errores 5xx, 137/137 accesos ajenos
bloqueados, 148/148 entradas no válidas rechazadas. Confirmados los arreglos del ciclo 1.

| Id     | Gravedad | Qué pasa                                                                                              | Estado | Arreglo                                                                                        |
| ------ | -------- | ----------------------------------------------------------------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------- |
| AUD-76 | Media    | El aviso de cambio de dispositivo quedaba arriba del chat, fuera de la vista, con el campo bloqueado. | hecho  | El aviso va justo encima del campo; adjuntar y grabar se ven apagados (`IconButton disabled`). |
| AUD-77 | Baja     | Icono de casa donde van personas (Colaboradores, perfil, listas vacías).                              | hecho  | Icono `perfil`.                                                                                |
| AUD-78 | Baja     | La foto de una publicación daba un salto al cargar.                                                   | hecho  | El hueco se reserva con `aspectRatio`.                                                         |
| AUD-79 | Baja     | Etiquetado y Lugar sin datos daban un falso error de conexión; Historias sin id, sin volver.          | hecho  | Estado «no encontrado» y cabecera con volver.                                                  |
| AUD-80 | Baja     | En oscuro, la franja de la barra no casaba con el fondo de Social.                                    | hecho  | `TabBar backdrop` con el fondo de Órbita.                                                      |

Propuestas sin aplicar: MEJ-76 a MEJ-83 (buscadores y estados vacíos unificados, insignias de no
leídos, llamadas repetidas).

Ciclo 3 (ea4531b; Banco y Comida, sin pagos): 3.905 peticiones, 0 errores 5xx, 256 acciones sin
fallos, ráfaga con p95 de 222 ms. Confirmados los arreglos del ciclo 2.

| Id     | Gravedad | Qué pasa                                                                                        | Estado | Arreglo                                                                               |
| ------ | -------- | ----------------------------------------------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------- |
| AUD-81 | Media    | En Publicar oferta el teclado tapaba «Salario» y «Preguntas».                                   | hecho  | `useRevealFocusedInput` mide con el cuerpo ya encogido y también al cambiar de campo. |
| AUD-82 | Baja     | Lugar y Etiquetado no encontrados titulaban «Aún no hay publicaciones».                         | hecho  | Título «Publicaciones».                                                               |
| AUD-83 | Baja     | «Inscribirme» 2 o 3 puntos cortado con teclado.                                                 | hecho  | Respiro al final de la hoja.                                                          |
| AUD-84 | Media    | Con la letra al máximo los botones doblaban su tamaño y tapaban contenido.                      | hecho  | Tope de 1,4 en el texto del botón.                                                    |
| AUD-85 | Media    | Con la letra al máximo, en Mis pedidos el nombre se partía letra a letra.                       | hecho  | `ListItem` pasa importe y botón debajo del texto.                                     |
| AUD-86 | Baja     | Cifras del panel del restaurante partidas.                                                      | hecho  | `StatGrid` encoge la cifra a una línea.                                               |
| AUD-87 | Baja     | Reseñas vacías con un texto pensado para el dueño.                                              | hecho  | Texto propio para clientes.                                                           |
| AUD-88 | Baja     | El Total del pedido, más pequeño y gris que un plato.                                           | hecho  | `KeyValue strong`.                                                                    |
| AUD-89 | Baja     | Un enlace a «Añadir plato» de un local ajeno abría el formulario (el servidor ya lo rechazaba). | hecho  | El formulario solo sale si el panel responde.                                         |

Propuestas sin aplicar: MEJ-84 a MEJ-91.

Ciclo 4 (10f01ba; Trabajo y Ajustes, Privacidad y Seguridad): 3.478 peticiones, 0 errores 5xx, 241
acciones sin fallos. Confirmados los arreglos del ciclo 3.

| Id     | Gravedad | Qué pasa                                                               | Estado    | Arreglo                                                                                                                   |
| ------ | -------- | ---------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------- |
| AUD-88 | Baja     | El Total seguía pesando como una línea.                                | hecho     | `KeyValue strong` con letra de título.                                                                                    |
| AUD-90 | Media    | Quien gestiona una empresa podía inscribirse en su oferta.             | hecho     | `apply` responde FORBIDDEN a miembros; la oferta propia enseña «Panel de empresa» y no el aviso de empresa sin verificar. |
| AUD-91 | Media    | Los 403 y 404 se enseñaban como fallo de conexión, con el pie visible. | hecho     | `Screen missing`: «No hemos encontrado esta página», sin pie (paneles, equipo, candidatos, plato).                        |
| AUD-92 | Baja     | Verificación ofrecía «Empezar» a una cuenta ya verificada.             | hecho     | Estado «Identidad verificada».                                                                                            |
| AUD-93 | Baja     | Invitar decía que Banco no estaba disponible a quien ya lo usa.        | hecho     | La nota solo sale sin Banco.                                                                                              |
| AUD-94 | Baja     | Passkeys sin acción en esta versión.                                   | propuesta | Es informativa; se deja para cuando haya dominio asociado.                                                                |

Propuestas sin aplicar: MEJ-92 a MEJ-99.

Ciclo 5 (1b93c84; seguridad a fondo): 4.204 peticiones, 80 pruebas de seguridad. Control de acceso
objeto a objeto, sesiones, límites de códigos, validación estricta, subidas, cabeceras y cifrado de
mensajes: bien. Los únicos 5xx fueron los cinco de AUD-95.

| Id      | Gravedad | Qué pasa                                                                       | Estado | Arreglo                                                                      |
| ------- | -------- | ------------------------------------------------------------------------------ | ------ | ---------------------------------------------------------------------------- |
| AUD-95  | Media    | Un carácter nulo en una búsqueda o un nombre daba 500.                         | hecho  | `ZodPipe` lo rechaza con 400 en cualquier cuerpo o consulta.                 |
| AUD-96  | Media    | Un error de base de datos escribía en el registro la consulta con sus valores. | hecho  | `safeError`: solo tipo, código y pila, también en pino-http.                 |
| AUD-97  | Baja     | Buscar locales y ofertas solo tenía el límite general.                         | hecho  | 900 por hora en `comida/restaurants` y `trabajo/jobs` (Social ya tenía 600). |
| MEJ-100 | Baja     | Retirar una candidatura ajena respondía 204 sin borrar nada.                   | hecho  | Responde NOT_FOUND.                                                          |

Propuestas sin aplicar: MEJ-101 a MEJ-106.

Ciclo 6 (d3e5f4c; usabilidad y flujos de principio a fin): 4.493 peticiones, 0 errores 5xx, 239
acciones sin fallos. Confirmados los arreglos del ciclo 5.

| Id      | Gravedad | Qué pasa                                                                          | Estado | Arreglo                                                                                                         |
| ------- | -------- | --------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------- |
| AUD-98  | Media    | Sin cuenta de Banco, Tarjetas, Enviar y Huchas decían «comprueba la conexión».    | hecho  | `AccountGate`: enseñan «abrir la cuenta», como la portada.                                                      |
| AUD-99  | Alta     | Tras reiniciarse el servidor, una app abierta dejaba de recibir mensajes en vivo. | hecho  | El canal exige el saludo en 5 s y, mientras no lo haya, cada reintento descarga por HTTP (y renueva la sesión). |
| AUD-100 | Baja     | La hora elegida al reservar se ensanchaba y descolocaba la rejilla.               | hecho  | Columnas más anchas.                                                                                            |
| AUD-101 | Baja     | Inicio no avisaba de chats sin leer.                                              | hecho  | Punto en el acceso a Mensajes (`useUnreadChats`, sin los de Citas).                                             |

Propuestas sin aplicar: MEJ-107 a MEJ-119.

Ciclo 7 (e6ca11e; accesibilidad e idiomas): 4.302 peticiones, 0 errores 5xx, 124/124 accesos
ajenos bloqueados. Catalán e inglés completos (2.698 claves) y con formatos correctos. Confirmados
los arreglos del ciclo 6.

| Id      | Gravedad | Qué pasa                                                                                                                     | Estado     | Arreglo                                                                             |
| ------- | -------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------- | ----------------------------------------------------------------------------------- |
| AUD-102 | Media    | El servidor no terminaba con SIGTERM mientras hubiera canales de chat abiertos: las apps seguían colgadas del proceso viejo. | hecho      | Al parar se cortan los canales (`hub.close()`) y el proceso sale como mucho en 5 s. |
| AUD-103 | Media    | VoiceOver decía «radio button» en inglés en Idioma y apariencia.                                                             | descartado | El rasgo lo lee el sistema en su idioma (el simulador está en inglés), no la app.   |
| AUD-104 | Baja     | Plurales sin forma singular («1 dispositivos»).                                                                              | hecho      | `_one`/`_other` en los cuatro textos con número variable, en los tres idiomas.      |
| AUD-105 | Baja     | En Social oscuro, blanco sobre el azul principal da 3,82:1.                                                                  | propuesta  | Es el color de Órbita, que Pau pidió copiar tal cual.                               |
| MEJ-123 | Baja     | Los menús que se pliegan no miraban «reducir movimiento».                                                                    | hecho      | Sin animación con esa opción.                                                       |

Propuestas sin aplicar: MEJ-120 a 122, 124 y 125.

Ciclo 8 (e1884a9; rendimiento y sin conexión): 6.037 peticiones, 0 errores 5xx. Arranque en frío
con contenido en 1,8 s, vuelta de segundo plano en 0,8 s, ninguna petición repetida por portada, sin
fugas de memoria. Confirmados los arreglos del ciclo 7.

| Id      | Gravedad | Qué pasa                                                                            | Estado    | Arreglo                                                                                                   |
| ------- | -------- | ----------------------------------------------------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------- |
| AUD-103 | Media    | VoiceOver leía en inglés los rasgos de los controles con el teléfono en castellano. | hecho     | La app declara sus idiomas (`CFBundleLocalizations`). En catalán los rasgos los pone iOS en castellano.   |
| AUD-106 | Media    | Con la red colgada, una petición esperaba sin límite y sin decir nada.              | hecho     | Límite de 15 s al leer y 25 s al escribir (120 s en archivos); el botón de enviar se apaga mientras sale. |
| AUD-107 | Media    | Repetir una reserva idéntica ocupaba dos mesas.                                     | hecho     | La misma cuenta, local, día y hora devuelve la reserva que ya hay.                                        |
| AUD-108 | Baja     | El feed de Social crece en línea recta con la carga (1,1 s con 100 a la vez).       | propuesta | Perfilar y caché corta por persona.                                                                       |

Propuestas sin aplicar: MEJ-126 a MEJ-132 (bandeja de historias más ligera, última respuesta guardada
sin conexión, cola de mensajes pendientes, pantalla de arranque según el tema).

Ciclo 9 (d3dfa31; regresión completa): unas 3.600 peticiones, 0 errores 5xx, 45 pantallas en claro
y oscuro. Todos los arreglos comprobados siguen bien; confirmados AUD-106 y AUD-107.

| Id      | Gravedad | Qué pasa                                                                                  | Estado | Arreglo                                                                                             |
| ------- | -------- | ----------------------------------------------------------------------------------------- | ------ | --------------------------------------------------------------------------------------------------- |
| AUD-103 | Media    | VoiceOver seguía diciendo «radio button» en inglés (React Native no trae esa traducción). | hecho  | Las opciones de lista son botones con estado «seleccionado», que iOS lee en el idioma del teléfono. |
| AUD-109 | Media    | Una segunda reserva a la misma hora para otro grupo devolvía la antigua.                  | hecho  | Solo se considera repetida si pide exactamente lo mismo.                                            |

Propuestas sin aplicar: MEJ-133 y MEJ-134.

Ciclo 10 (b2f697f; ronda final): 3.838 peticiones, 0 errores 5xx, 145/145 accesos ajenos bloqueados,
43 pantallas repasadas sin regresiones ni fallos nuevos. Confirmados AUD-103 y AUD-109.

Resumen de la cuarta serie: 37.690 peticiones, 1.373/1.373 accesos ajenos bloqueados y ningún error
5xx salvo los cinco provocados a propósito en el ciclo 5 (ya corregido). 43 fallos (1 alto, 16 medios
y 26 bajos), 39 corregidos y confirmados. Abiertos, todos bajos: AUD-75 (arranque en frío de
`/v1/comida/home`), AUD-94 y AUD-105 (propuestas) y AUD-108 (feed con mucha carga). De antes siguen
AUD-61 (aplazado), AUD-65 (decisión de Pau) y AUD-23 (online). Propuestas por orden de valor: bandeja
de salida del chat (MEJ-130), última respuesta guardada sin conexión (MEJ-127/128), aviso de carga
lenta (MEJ-134), rendimiento del feed e historias (AUD-108, MEJ-126/132), zonas de toque de 44 pt y
rol de pestaña (MEJ-120/124) y flujos que se cortan (MEJ-107 a 109). Sin cubrir: iPhone SE, pagos y
Citas (por norma) y passkeys.

### Quinta serie de auditorías (24-12): seguridad, UI/UX, robustez y estructura por separado

Pau, 23-12: «quiero que hagas 10 auditorias independientes para: seguridad, UI/UX, robustez y
estructura de la app por separado». Diez vueltas; en cada una, cuatro auditorías independientes con
su informe (SEG, UX, ROB, EST) y los arreglos antes de la siguiente.

Vuelta 1 (420c679): 12 hallazgos de seguridad, 7 de UI/UX, 5 de robustez y 19 de estructura.

| Id              | Gravedad | Qué pasa                                                                                                                                    | Estado    | Arreglo                                                                           |
| --------------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------- | --------- | --------------------------------------------------------------------------------- |
| SEG-02          | Alta     | El límite de las rutas de acceso se saltaba mandando un token inventado distinto cada vez.                                                  | hecho     | `AUTH_THROTTLE` cuenta siempre por IP (`byIp`).                                   |
| EST-02          | Alta     | «11.50» escrito con punto se leía como 1.150 €.                                                                                             | hecho     | `euroCents` distingue miles («19.500») de decimales («11.50»), con pruebas.       |
| EST-01          | Alta     | Cambiar un filtro a mitad de carga dejaba la lista con el filtro viejo.                                                                     | hecho     | `usePaged` numera las peticiones y descarta la respuesta antigua.                 |
| UX-01           | Media    | VoiceOver leía «checkbox, unchecked» en inglés.                                                                                             | hecho     | Casillas y encuestas dan su estado traducido (`accessibilityValue`).              |
| ROB-02, ROB-03  | Baja     | Comentarios solo con caracteres invisibles o con cientos de saltos de línea.                                                                | hecho     | `visibleText` en el contrato del comentario.                                      |
| SEG-01          | Alta     | La recuperación de cuenta no ata el selfie a la identidad original.                                                                         | pendiente | Necesita proveedor de verificación real (hoy simulado); requisito de lanzamiento. |
| SEG-03 a SEG-06 | Media    | Cambios delicados sin volver a identificarse, carrera al verificar códigos, pista de si la cuenta existe al recuperar, congelar sin salida. | pendiente | Núcleo de identidad: se agrupan para una vuelta propia.                           |
| ROB-01          | Media    | «Atrás» descarta un formulario a medias sin preguntar.                                                                                      | pendiente |                                                                                   |

Sin tocar todavía: SEG-07 a SEG-12, UX-02 a UX-07, ROB-04, ROB-05 y EST-03 a EST-19.

Vuelta 2 (4dad2aa; Social y Mensajes): 13 hallazgos de seguridad, 6 de UI/UX, 6 de robustez y 18 de
estructura. Confirmados de la vuelta 1: SEG-02 y EST-02. UX-01, ROB-02 y ROB-03 estaban a medias.

| Id                      | Gravedad     | Qué pasa                                                                                        | Estado    | Arreglo                                                                                                                                                                                             |
| ----------------------- | ------------ | ----------------------------------------------------------------------------------------------- | --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEG-13                  | Alta         | Un perfil de Citas en pausa, en incógnito u oculto se abría por su enlace, con fotos y voz.     | hecho     | `profiles.reachable`: por enlace se ve lo mismo que en Descubrir (en pausa, solo con un «me gusta» de por medio; en incógnito, solo a quien ella dio «me gusta»).                                   |
| SEG-14                  | Alta         | «Mensajes: nadie» se guardaba pero no se aplicaba.                                              | hecho     | `messaging/modeRules.ts`: el móvil que recibe descarta el primer mensaje y la invitación a un grupo de quien no tiene ya chat. El servidor no puede hacerlo: no sabe el modo de un mensaje cifrado. |
| SEG-16                  | Media        | Un grupo creado por un desconocido entraba directo, también en modo Citas.                      | hecho     | `mayInvite`: en un modo con política solo de quien podría escribirte.                                                                                                                               |
| SEG-15                  | Media        | Una coautoría salía en el otro perfil aunque hubiera bloqueo con la autora.                     | hecho     | `byAuthor` aplica `postFilter`.                                                                                                                                                                     |
| SEG-17                  | Media        | Adjuntos del chat sin cupo por cuenta.                                                          | hecho     | `ATTACHMENT_QUOTA_BYTES` (5 GB a la vez). La descarga sigue yendo por id secreto: el contenido va cifrado y el servidor no sabe quién es el destinatario.                                           |
| SEG-19                  | Baja         | La foto de una publicación archivada seguía descargándose.                                      | hecho     | `media.allowed` pregunta por la publicación.                                                                                                                                                        |
| SEG-20                  | Baja         | Una historia retirada por moderación seguía en la destacada.                                    | hecho     | `visibleStories` la quita salvo para su autora.                                                                                                                                                     |
| UX-08                   | Media        | Las casillas seguían diciendo «checkbox, checked» además del texto traducido.                   | hecho     | Casillas, encuestas y selectores son `button` con el estado en texto o `selected`.                                                                                                                  |
| UX-09                   | Media        | «Cerrar» de una oferta no existía para VoiceOver (botón dentro de una fila pulsable).           | hecho     | `ListItem trailingControl` separa la fila y el botón (panel de empresa, pedidos, Actividad).                                                                                                        |
| UX-11, UX-12, UX-13     | Baja         | Guardados vacío sin estado vacío; `/mensajes/grupo` en blanco; «Denunciar oferta» en la propia. | hecho     | `EmptyState`, `Screen missing` y sin botón para quien gestiona la empresa.                                                                                                                          |
| ROB-06, ROB-07          | Baja         | Invisibles que aún pasaban; líneas en blanco con espacios.                                      | hecho     | `visibleText` exige algo legible y quita espacios finales antes de colapsar.                                                                                                                        |
| ROB-08                  | Media        | Con la cámara negada, «Permitir» no hacía nada.                                                 | hecho     | `shell/permission.ts`: si el sistema ya no deja preguntar, abre los ajustes de la app.                                                                                                              |
| SEG-18, SEG-21 a SEG-25 | Media y baja | Restos tras borrar la cuenta, claves de un solo uso gastadas por terceros, denuncias.           | pendiente |                                                                                                                                                                                                     |
| ROB-09, ROB-10          | Media        | Orden y caducidad con el reloj de quien envía; chats sin paginar.                               | pendiente |                                                                                                                                                                                                     |
| EST-20 a EST-22         | Alta         | Consultas en serie en menciones e historias; un paquete de claves por envío.                    | pendiente | Vuelta de rendimiento.                                                                                                                                                                              |

Sin tocar todavía: UX-10, ROB-11 (a confirmar en un móvil real) y EST-23 a EST-37.

Vuelta 3 (7f2dccd; Banco y Comida, sin pagos): 9 hallazgos de seguridad, 4 de UI/UX, 3 de robustez y
20 de estructura. De la vuelta 2 se confirman en vivo SEG-14 (mensajes), SEG-19, UX-08, UX-09, UX-11
a UX-13 y ROB-06 a ROB-08; en el código, SEG-13, SEG-15 y SEG-20.

| Id             | Gravedad | Qué pasa                                                                                                                                                    | Estado    | Arreglo                                                                                                                         |
| -------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------- |
| SEG-29         | Media    | `lumen:///(pilares)/banco/importe?para=…` abría «Enviar dinero» con destinatario: el veto a pantallas de pago se saltaba escribiendo la ruta de otra forma. | hecho     | `links/deepLinks.ts` normaliza (descodifica, quita grupos y barras, sin mayúsculas) antes de comparar; 10 variantes en pruebas. |
| SEG-30         | Media    | `POST /v1/banco/topups` sin comprobar el banco de pruebas.                                                                                                  | hecho     | Solo existe con `bank.sandbox`, como las compras con tarjeta.                                                                   |
| SEG-27         | Media    | Quien lleva un local podía reseñarlo.                                                                                                                       | hecho     | `reviews.isCustomer` excluye a quien lo gestiona. La reserva sin asistencia sigue contando: falta marcar la asistencia.         |
| EST-38         | Alta     | 500 pedidos sin nada que cobrar tapaban las liquidaciones siguientes.                                                                                       | hecho     | `settlements.due` filtra en SQL (`EARNS`).                                                                                      |
| EST-39         | Alta     | Una devolución imposible paraba la cola de devoluciones.                                                                                                    | hecho     | `settleRefunds` sigue con las demás y cuenta solo las hechas.                                                                   |
| EST-41         | Alta     | Las tareas de cada hora no corrían al arrancar (un servidor que se duerme no llega a la hora).                                                              | hecho     | `main.ts`: `hourly()` al arrancar y cada hora. Sigue sin ejecutor único.                                                        |
| ROB-12         | Baja     | Dirección de entrega solo con caracteres invisibles.                                                                                                        | hecho     | `visibleText` pasa a `contracts/common` y se usa en la dirección.                                                               |
| UX-14, UX-16   | Baja     | «Repetir» y «Seguir» sin decir de qué fila; «ES22 •••• 4209» leído con viñetas.                                                                             | hecho     | Etiquetas con el nombre; `banco.ibanEnding` y `banco.cardEnding`.                                                               |
| SEG-26, SEG-28 | Media    | Huecos del antifraude; «no llegó» devuelve todo sin revisar.                                                                                                | pendiente | Cambian reglas de Banco y de Comida: para decidir.                                                                              |
| EST-40, EST-42 | Alta     | Cobro y pedido en bases distintas sin registro intermedio; saldo sumando todo el historial.                                                                 | pendiente | Vuelta propia de Banco.                                                                                                         |
| UX-15          | Media    | Las pestañas de arriba no se anuncian como pestañas.                                                                                                        | pendiente |                                                                                                                                 |

Sin tocar todavía: SEG-31 a SEG-34, UX-17, ROB-13, ROB-14 y EST-43 a EST-57. De la vuelta 2 siguen
SEG-17 (descarga por id) y la parte de SEG-14 de Citas (modo apagado y distancia).

Vuelta 4 (4237f13; Trabajo, ajustes de la cuenta, Inicio, avisos y soporte): 9 hallazgos de
seguridad, 4 de UI/UX, 2 de robustez y 21 de estructura. De la vuelta 3 se confirman SEG-29 (11
variantes de enlace en vivo), SEG-30, SEG-27, EST-38, EST-39, EST-41, ROB-12, UX-14 y el IBAN de UX-16.

| Id                     | Gravedad | Qué pasa                                                                                                                      | Estado    | Arreglo                                                                                                                   |
| ---------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------- |
| SEG-37                 | Media    | Los límites por hora (exportar datos, inscribirse, denunciar, Banco) se contaban por token: renovar la sesión los reiniciaba. | hecho     | `AccountThrottlerGuard`: tras autenticar, los mismos límites se cuentan otra vez por cuenta. Prueba de extremo a extremo. |
| SEG-41                 | Baja     | Se podía poner de nombre visible «Soporte LUMEN» o «Equipo de LUMEN ✔».                                                       | hecho     | `assertDisplayName` en el núcleo de identidad.                                                                            |
| UX-16                  | Baja     | La tarjeta se seguía leyendo «Virtual •••• 3950».                                                                             | hecho     | Etiqueta de `CardFace` y de las filas con `banco.cardEnding`.                                                             |
| UX-18                  | Media    | Con el id de un caso de soporte ajeno o de una empresa ajena salía el formulario vacío.                                       | hecho     | `Screen missing` en el caso; `EditScreen missing` al publicar si la empresa no es tuya.                                   |
| ROB-15                 | Baja     | Cartas, soporte y nombres de lista solo con caracteres invisibles.                                                            | hecho     | `visibleText` en los textos cortos de Trabajo, soporte y listas.                                                          |
| EST-60, SEG-03         | Alta     | Borrar la cuenta, quitar los dos pasos o las passkeys solo piden el token.                                                    | pendiente | Volver a identificarse antes de un cambio delicado: vuelta 5.                                                             |
| EST-58, SEG-42         | Alta     | Un turno se podría pagar dos veces.                                                                                           | pendiente |                                                                                                                           |
| EST-59, SEG-40         | Alta     | La empresa queda huérfana si su dueña se da de baja.                                                                          | pendiente |                                                                                                                           |
| EST-61                 | Alta     | El centro de avisos recalcula todo cada 45 s.                                                                                 | pendiente | Vuelta de rendimiento.                                                                                                    |
| SEG-35, SEG-36, SEG-43 | Media    | EMP-09 mira la passkey de la cuenta y no la de la sesión; añadir a un equipo sin aceptación; Trabajo ignora el bloqueo.       | pendiente |                                                                                                                           |

Sin tocar todavía: SEG-38, SEG-39, UX-15, UX-17, UX-19 a UX-21, ROB-16 y EST-62 a EST-78.

Vuelta 5 (ffc9a44; acceso, seguridad de la cuenta y cliente de mensajería cifrada): 7 hallazgos de
seguridad, 4 de UI/UX, 18 de robustez y 10 de estructura. De la vuelta 4 se confirman en vivo SEG-37,
SEG-41, UX-16, UX-18 y ROB-15.

| Id                                      | Gravedad | Qué pasa                                                                                                          | Estado    | Arreglo                                                                                                |
| --------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------ |
| SEG-04                                  | Media    | Varias peticiones a la vez probaban más contraseñas de dos pasos de las permitidas.                               | hecho     | `access.takePending` gasta el intento en una sola sentencia; reactivar la cuenta, 5 intentos por hora. |
| SEG-05                                  | Media    | Al empezar una recuperación, el id de verificación delataba si la cuenta existía.                                 | hecho     | Se abre una verificación igual, que no se guarda.                                                      |
| SEG-11, ROB-34                          | Media    | 11 renovaciones de sesión por minuto desde una red bloqueaban a todos.                                            | hecho     | `REFRESH_THROTTLE`: 120 por minuto e IP.                                                               |
| SEG-45, ROB-19                          | Media    | Un móvil nuevo sustituía la copia de seguridad buena por una vacía.                                               | hecho     | `backupIfDue` no pisa una copia que no se abre con la clave de este móvil.                             |
| ROB-21                                  | Alta     | Cualquier error al abrir la base local del chat la borraba, con la identidad.                                     | hecho     | Solo se borra si la clave no abre el fichero.                                                          |
| ROB-22                                  | Alta     | Si el llavero fallaba al arrancar, la app se quedaba en la pantalla de inicio.                                    | hecho     | `restore` abre sin sesión.                                                                             |
| UX-22                                   | Media    | Un dato rechazado por el servidor solo decía «No se ha podido guardar».                                           | hecho     | `errors.invalidData`; decir qué campo queda pendiente.                                                 |
| ROB-15 (riesgo)                         | Media    | Las respuestas reutilizaban el esquema de entrada con limpieza de texto.                                          | hecho     | Carta y dirección tienen esquema de respuesta propio; `short` de Trabajo vuelve a ser texto simple.    |
| SEG-41 (ajuste)                         | Baja     | «Illumenia» se rechazaba.                                                                                         | hecho     | Se mira palabra a palabra y letra a letra.                                                             |
| SEG-44                                  | Alta     | Un dispositivo añadido a una cuenta se acepta sin aviso a sus contactos.                                          | pendiente | Cambia el modelo de confianza del chat (AUD-65): para decidir.                                         |
| SEG-01, SEG-03, EST-60                  | Alta     | La recuperación entra sin dos pasos; borrar la cuenta o quitar factores solo piden el token.                      | pendiente | Decisión de producto: qué se exige a quien perdió el acceso y antes de un cambio delicado.             |
| ROB-17, ROB-18, ROB-20, EST-79 a EST-81 | Alta     | El chat confirma antes de guardar, sin cola de envío, sin exclusión al cifrar y sin migraciones de la base local. | pendiente | Vuelta propia del cliente de mensajería.                                                               |

Sin tocar todavía: SEG-06, SEG-08, SEG-09, SEG-46 a SEG-50, UX-23 a UX-25, ROB-23 a ROB-33 y EST-82 a
EST-88.

Vuelta 6 (38d9751; rendimiento, estructura, panel interno y letra grande): 11 hallazgos de seguridad,
5 de UI/UX, 7 de robustez y 9 de estructura; 0 errores del servidor. De la vuelta 5 se confirman en
vivo SEG-04, SEG-05, SEG-11, el límite de reactivar y SEG-41.

| Id              | Gravedad   | Qué pasa                                                                                                | Estado    | Arreglo                                                                                 |
| --------------- | ---------- | ------------------------------------------------------------------------------------------------------- | --------- | --------------------------------------------------------------------------------------- |
| EST-58          | Alta       | Dos gestores podían pagar el mismo turno a la vez.                                                      | hecho     | `contracts.pay` reserva el contrato antes de mover dinero y lo libera si el pago falla. |
| EST-59          | Alta       | Al borrar la cuenta del propietario, la empresa quedaba sin dueño y con ofertas abiertas.               | hecho     | `companies.inherit`: hereda alguien del equipo o se cierran las ofertas.                |
| ROB-35          | Alta       | Un fallo de red al comprobar la copia apagaba la copia automática para siempre.                         | hecho     | Solo se recuerda «no es mía» si la copia llega y la clave no la abre.                   |
| SEG-55          | Baja       | Trabajo volvía a aceptar textos hechos de caracteres invisibles.                                        | hecho     | `short` usa otra vez `visibleText`.                                                     |
| SEG-51          | Media      | Un token inventado abría un contador nuevo en rutas sin sesión con límite por hora.                     | hecho     | `perHourByIp` en la entrada al panel y en el aviso de contenido ilegal.                 |
| ROB-41          | Media      | Un valor del llavero a medio escribir hacía fallar la lectura.                                          | hecho     | `secureValue.load` lo trata como vacío.                                                 |
| EST-90          | Alta       | Matches y likes de Citas montaban todas las filas, con varias consultas cada una.                       | parcial   | Tope de 100 más recientes; queda juntar las consultas.                                  |
| EST-89          | Alta       | Descubrir de Citas solo mira los últimos 300 perfiles.                                                  | pendiente | Filtro en la consulta: vuelta propia de Citas.                                          |
| ROB-38 a ROB-40 | Alta/Media | Base local dañada, bucle sin salida y base de otra cuenta.                                              | pendiente | Con el resto del cliente de mensajería (EST-79 a EST-81).                               |
| UX-26 a UX-30   | Media      | Letra grande: cabecera de Reels, botones que crecen poco, pie que tapa, errores sin conexión distintos. | pendiente | Vuelta 7.                                                                               |

Sin tocar todavía: SEG-52 a SEG-54, SEG-56 a SEG-61, ROB-36, ROB-37 y EST-91 a EST-97.

Vuelta 7 (a4802a2; letra grande, sin conexión y Citas en código): 9 hallazgos de seguridad, 3 de
UI/UX, 14 de robustez y 3 de estructura; 0 errores del servidor. De la vuelta 6 se confirman en vivo
SEG-51 y SEG-55.

| Id                     | Gravedad | Qué pasa                                                                                              | Estado    | Arreglo                                                                                      |
| ---------------------- | -------- | ----------------------------------------------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------- |
| SEG-63                 | Alta     | Un perfil de Citas retirado por moderación seguía usando Citas y podía borrarse para volver limpio.   | hecho     | `visibleTo` mira el perfil de quien pide; guardar y borrar un perfil retirado dan FORBIDDEN. |
| ROB-52                 | Alta     | Sin conexión, el perfil profesional salía vacío y «Guardar» podía pisar el real.                      | hecho     | El formulario no se pinta hasta tener lo guardado; con fallo, error y «Reintentar».          |
| SEG-62                 | Media    | Tras deshacer un match o denunciar, el perfil y sus fotos seguían abriéndose por id.                  | hecho     | `profiles.partedWays` en `reachable`.                                                        |
| EST-58 (resto)         | Alta     | Un fallo de la Cartera a medias y un reintento con otra clave pagaban dos veces.                      | hecho     | La clave de la operación es el contrato.                                                     |
| EST-59 (resto)         | Media    | Heredaba la empresa cualquiera del equipo.                                                            | hecho     | Primero quien ya la gestiona.                                                                |
| EST-98                 | Media    | El tope de matches ordenaba por la fecha del like propio.                                             | hecho     | Orden por la fecha del match.                                                                |
| ROB-45                 | Baja     | Una respuesta vacía o cortada dejaba la copia automática apagada.                                     | hecho     | Solo cuenta un fallo al descifrar una copia completa.                                        |
| UX-26                  | Media    | Con letra grande, el título de Reels pisaba las pestañas y estas la cámara.                           | hecho     | Tope de 1,3 en la cabecera con pestañas.                                                     |
| UX-29                  | Media    | «Guardar» fijo sin cambios tapaba el final de Editar perfil.                                          | hecho     | `changed` en Editar perfil.                                                                  |
| SEG-64 a SEG-67        | Media    | Ubicación estimable, denuncias que delatan perfil, contactos ocultos y verificación de edad a medias. | pendiente | Vuelta 8.                                                                                    |
| ROB-42                 | Media    | Reintentar una creación tras perder la respuesta la duplica.                                          | pendiente | Clave de idempotencia en el cliente: vuelta 8.                                               |
| ROB-49 a ROB-55, UX-33 | Media    | Sin conexión, cada pantalla avisa distinto.                                                           | pendiente | Vuelta 8.                                                                                    |

Sin tocar todavía: SEG-68 a SEG-70, UX-27, UX-28, UX-30 a UX-32, ROB-43, ROB-44, ROB-46 a ROB-48, EST-89,
EST-90 (lote), EST-99 y EST-100.

Vuelta 8 (73a3781; Banco en código, Mensajes completo, reintentos y migraciones): 10 hallazgos de
seguridad, 4 de UI/UX, 9 de robustez y 6 de estructura. El libro de Banco sale bien (doble entrada,
saldos calculados, asientos que no se editan). De la vuelta 7 se confirman en vivo ROB-52, UX-26 y
UX-29.

| Id              | Gravedad | Qué pasa                                                                                                           | Estado    | Arreglo                                                                                                                                                                      |
| --------------- | -------- | ------------------------------------------------------------------------------------------------------------------ | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ROB-58          | Alta     | Un mensaje que no se podía descifrar se descartaba sin decir nada.                                                 | hecho     | `FetchResult.unreadableFrom`; el chat avisa de que un mensaje de esa persona no se ha podido leer.                                                                           |
| SEG-67 (NUC-06) | Media    | Muchas rutas de Banco, Citas y Trabajo no comprobaban la edad verificada, y nada la volvía a mirar si se retiraba. | hecho     | `AdultGuard` tras la autenticación, en cada petición; `@AllowUnverified()` solo en ver el estado, el alta y borrar el perfil propio. Trabajo enseña «Verifica tu identidad». |
| SEG-63 (resto)  | Alta     | Un perfil retirado seguía recibiendo tarjetas en Descubrir.                                                        | hecho     | `discover` devuelve vacío con `removedAt`.                                                                                                                                   |
| UX-34           | Media    | «Guardar» aparecía bajo el dedo al cambiar un interruptor y el formulario saltaba.                                 | hecho     | El pie de `EditScreen` está siempre; sin cambios, «Guardar» apagado.                                                                                                         |
| SEG-72          | Media    | Banco sin topes por día o mes ni reautenticación para ver la tarjeta.                                              | pendiente | Decisión de producto: importes y cuándo pedir passkey.                                                                                                                       |
| SEG-71, SEG-76  | Media    | Clave de idempotencia por iniciador en el libro y sola en la entidad.                                              | pendiente | Con el resto de idempotencia (ROB-42).                                                                                                                                       |
| ROB-42, ROB-61  | Media    | Volver a pulsar tras perder la respuesta duplica creaciones.                                                       | pendiente | Cabecera `Idempotency-Key` y tabla en el servidor: cambio transversal.                                                                                                       |
| ROB-56, ROB-57  | Media    | Arranque en frío sin red: Inicio casi vacío y chat en «Preparando el cifrado».                                     | pendiente | Vuelta 9.                                                                                                                                                                    |
| EST-99, EST-100 | Media    | Índices que faltan y refrescos de sesión acumulados.                                                               | pendiente | Migraciones propuestas; van en un PR aparte con aviso al alojamiento.                                                                                                        |

Sin tocar todavía: SEG-73 a SEG-75, SEG-77 a SEG-80, UX-27 (medidas ya tomadas), UX-35 a UX-37, ROB-59,
ROB-60, ROB-62 a ROB-64 y EST-101 a EST-106.

Vuelta 9 (2ce5179; regresión completa): ronda de 10 minutos con 5 cuentas, 4.062 peticiones, 0
errores 5xx, p95 de 20 ms, 125/125 accesos ajenos bloqueados y 128/128 entradas inválidas rechazadas.
17 hallazgos nuevos, ninguno alto. Se confirman en vivo el guard de edad (105 de 105 rutas no exentas
dan 403 sin verificar), ROB-58 y UX-34.

| Id      | Gravedad | Qué pasa                                                                                        | Estado    | Arreglo                                                                                   |
| ------- | -------- | ----------------------------------------------------------------------------------------------- | --------- | ----------------------------------------------------------------------------------------- |
| SEG-81  | Media    | Con la verificación retirada, el dinero seguía moviéndose desde Comida y los eventos de Social. | hecho     | `accounts.requireVerified` en pagos entre personas, cobros de comercio y liquidaciones.   |
| EST-108 | Media    | Inicio y los avisos seguían enseñando Banco y Citas sin verificación.                           | hecho     | El centro deja fuera Banco, Citas y Trabajo si la cuenta no está verificada.              |
| SEG-84  | Baja     | «Equipo \u202eNEMUL» se guardaba y se veía «Equipo LUMEN».                                      | hecho     | Los caracteres de sentido de lectura se quitan en `visibleText` y en `DisplayNameSchema`. |
| UX-38   | Baja     | «Guardar» encendido sin cambios en Editar publicación y Preferencias de Citas.                  | hecho     | `changed` en los dos.                                                                     |
| ROB-65  | Media    | El aviso de mensaje sin descifrar no se guarda ni pide sesión nueva.                            | pendiente | Con el resto del cliente de mensajería.                                                   |
| EST-107 | Media    | La contraseña de dos pasos se calcula en el hilo principal (0,5 s).                             | hecho     | `crypto.argon2` de Node (D-186).                                                          |

Sin tocar todavía: SEG-82, SEG-83, SEG-85, UX-39, UX-40 y EST-109 a EST-114.

Vuelta 10 (2fc13c9; ronda final): 3.522 peticiones con 5 cuentas en 10 minutos, 0 errores 5xx, p95
de 22 ms, ninguna ruta por encima de 300 ms, 131/131 accesos ajenos bloqueados y 155/155 entradas
inválidas rechazadas. Se confirman SEG-81, EST-108, SEG-84 y UX-38. 8 hallazgos nuevos, ninguno alto:
SEG-86 a SEG-88 (nombres y textos con caracteres invisibles que quedan, a quién se mira la
verificación al pedir dinero), UX-41, UX-42 y EST-115 a EST-117 (una sola definición de «cuenta
verificada»). Quedan abiertos.

#### Quinta serie: resumen de las diez vueltas

| Área       | Hallazgos | Altas | Medias | Bajas |
| ---------- | --------- | ----- | ------ | ----- |
| Seguridad  | 88        | 6     | 33     | 49    |
| UI/UX      | 42        | 0     | 13     | 29    |
| Robustez   | 65        | 10    | 29     | 26    |
| Estructura | 117       | 19    | 57     | 41    |

312 hallazgos en total, ninguno crítico. Corregidos y confirmados en el Mac: 52, más 8 a medias. Las
rondas de carga de las vueltas 9 y 10 salen sin errores del servidor.

Abiertos que necesitan una decisión de Pau:

- SEG-01, SEG-03 y EST-60: qué se exige a quien recupera la cuenta y antes de borrar la cuenta o
  quitar los dos pasos o las passkeys.
- SEG-06: si se puede congelar una cuenta que no tiene forma de reactivarse.
- SEG-44 (y AUD-65): avisar a los contactos cuando una cuenta añade un dispositivo.
- SEG-72: topes diarios y mensuales en Banco y passkey para ver los datos de la tarjeta.
- SEG-26 y SEG-28: reglas de negocio de Comida.
- SEG-73: producción no debe arrancar con banco, tienda y verificación simulados (requisito de
  lanzamiento).

Abiertos técnicos grandes, cada uno para un trabajo propio:

- Cliente de mensajería: guardar antes de confirmar, cola de envío, exclusión al cifrar, versión del
  esquema de la base local (ROB-17, ROB-18, ROB-20, ROB-38, ROB-65, EST-79 a EST-81).
- Idempotencia de todas las creaciones (ROB-42, ROB-61, SEG-71).
- Rendimiento de Citas (EST-89, EST-90) y resto de comprobaciones de perfil retirado (SEG-63).
- Índices y limpieza de sesiones, con migraciones (EST-99, EST-100).
- Letra grande en botones y chips (UX-27) y estados sin conexión iguales en todas las pantallas
  (UX-28, UX-33, ROB-49 a ROB-57).

### Altos abiertos tras la quinta serie (primera tanda)

| Hallazgo | Qué se ha hecho                                                                                                                                                                                                                          |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ROB-17   | El cliente de mensajería guarda cada mensaje descifrado junto con el avance de la sesión (`inbox:<id>`) y lo vuelve a entregar hasta que la app confirma con `settle` que lo guardó.                                                     |
| ROB-18   | `send`, `sendToMany`, `fetch` y `acceptIdentity` pasan por una cola: nunca se pisan los cambios de sesión. Sigue abierto el cruce de dos primeros mensajes simultáneos (el motor guarda una sesión por dispositivo).                     |
| SEG-72   | Topes de envío por cuenta: 3.000 € en 24 h y 10.000 € en 30 días (`SPENDING_LIMITS`), en pagos entre personas y SEPA, no en nóminas. Se cambian con `BANK_DAILY_LIMIT_CENTS` y `BANK_MONTHLY_LIMIT_CENTS`. Error `SPENDING_LIMIT` (409). |
| SEG-63   | `RemovedProfileGuard` en todas las rutas de Citas: un perfil retirado por moderación solo llega a su estado y a su propio perfil.                                                                                                        |
| EST-90   | Matches y likes recibidos se resuelven con `visibleMany` y `presentMany`: cuatro consultas en total, antes varias por persona.                                                                                                           |
| EST-89   | Descubrir mira los perfiles por tandas de 300 (hasta 10) hasta llenar la página, y presenta las tarjetas con una sola consulta de fotos.                                                                                                 |

### Altos abiertos tras la quinta serie (segunda tanda)

| Hallazgo | Qué se ha hecho                                                                                                                                                                                                                                                                                                            |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ROB-20   | Renovar la sesión es una sola transacción con el token bloqueado. Repetir un refresco ya usado se atiende durante `REFRESH_RETRY_SECONDS` (60 s) anulando lo entregado la primera vez, así que solo hay una cadena viva; más tarde sigue cerrando la sesión (SEC-10). La app repite una vez la renovación si falla la red. |
| EST-79   | La base local de los chats lleva versión (`PRAGMA user_version`) y pasos ordenados en `messaging/schemaVersion.ts`; una base de una app más nueva no se toca.                                                                                                                                                              |

### Altos abiertos tras la quinta serie (tercera tanda, tras el repaso del Mac)

| Hallazgo | Qué se ha hecho                                                                                                                                                                           |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEG-89   | El tope de envíos se comprueba dentro de `Ledger.post`, con la cuenta ya bloqueada: varios envíos a la vez no lo pasan.                                                                   |
| SEG-90   | Al estar en el libro, ningún camino se salta el tope; pagar una petición pasa además por la regla de fraude (`payments.screen`).                                                          |
| CHAT-01  | Antes de cifrar se compara la identidad que publica el contacto con la aceptada (`engine.trusts`): si cambió, no se envía y sale el aviso para aceptarla (`messages.identityBlocksSend`). |
| ROB-65   | El aviso de «mensaje que no se pudo leer» se guarda en las preferencias del móvil y sobrevive a cerrar la app.                                                                            |
| SEG-63   | Denunciar y deshacer un match siguen abiertos con el perfil retirado (`@AllowRemoved`); el filtro tiene prueba por HTTP.                                                                  |

### Altos abiertos tras la quinta serie (cuarta tanda)

| Hallazgo       | Qué se ha hecho                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EST-60, SEG-03 | Borrar la cuenta y quitar el segundo paso o una passkey piden haber confirmado la identidad en los últimos 10 minutos (`@RecentlyConfirmed`, `ConfirmationGuard`). Se confirma con un código al teléfono o al correo de la cuenta (`POST v1/account/confirmation` y `/verify`); una sesión recién abierta ya cuenta. Migración de identidad `0007_confirmacion` (`sessions.confirmed_at`). Se enciende con `CONFIRM_SENSITIVE_ACTIONS`; por defecto solo en producción. En la app, `useConfirmedAction` abre la hoja del código y repite la acción. |
| ROB-20b        | En una repetición del refresco, el token entregado la primera vez queda como usado hace mucho: presentarlo cierra la sesión en vez de contar como otra repetición.                                                                                                                                                                                                                                                                                                                                                                                  |
| CHAT-01        | Al aceptar la identidad nueva se borra el «no se ha enviado» anterior.                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

### Altos abiertos tras la quinta serie (quinta tanda)

| Hallazgo       | Qué se ha hecho                                                                                                                                                                                                                                                                                                                                                                  |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SEG-44, AUD-65 | Cuando un contacto ya conocido escribe o recibe desde un dispositivo nuevo, el cliente lo apunta (`engine.isNewDeviceOf`, `drainNewDevices`) y el chat lo avisa sin bloquear el envío (`messages.newDevice`). El aviso se guarda en el móvil, como el de mensaje ilegible (`PEER_NOTICES`). Un dispositivo ya conocido que cambia de identidad sigue bloqueando hasta aceptarla. |

Siguen abiertos de los altos: el cruce de dos primeros mensajes simultáneos (el motor guarda una sesión por
dispositivo), EST-20, EST-21, EST-22, EST-40, EST-42, EST-61, EST-80, EST-81, ROB-38 y SEG-01 (recuperación,
requisito de lanzamiento).

### Altos de rendimiento y chat, y medios de seguridad e interfaz (24-12)

Encargo del coordinador tras el PR 33: cerrar los altos que quedaban y seguir con los medios que
afectan a interfaz, seguridad o uso.

| Hallazgo                      | Qué se ha hecho                                                                                                                                                               |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EST-20                        | `MENTIONS_MAX` 20 y `HASHTAGS_MAX` 30 en `extractTags`: un texto no dispara cientos de búsquedas.                                                                             |
| EST-21                        | La bandeja de historias ya no consulta la visibilidad autora por autora.                                                                                                      |
| EST-22                        | `GET /v1/messaging/devices/:accountId` da dispositivos e identidades sin gastar claves; el cliente solo pide paquetes cuando le falta alguna sesión.                          |
| EST-40                        | Comida apunta el cobro (`order_intents`, migración `0009_intentos`) antes de cobrar; `settleIntents` devuelve cada hora los cobros que se quedaron sin pedido.                |
| EST-42                        | La liquidación comprueba el saldo de `comercios` con la cuenta ya bloqueada (`covered`); las cuentas de sistema se leen una vez. Los saldos materializados quedan pendientes. |
| EST-61                        | El centro lee las preferencias una vez, espera como mucho 4 s a cada pilar y deja aviso en el registro si uno falla; Trabajo usa una consulta corta (`movedSince`).           |
| ROB-38                        | Una base local que no abre con una clave que ya existía se aparta (`lumen-mensajes.danada.db`) en vez de borrarse.                                                            |
| SEG-06                        | No se congela una cuenta sin passkey ni contraseña de dos pasos (409).                                                                                                        |
| SEG-47                        | Un resultado de menor de edad es definitivo: no se puede pedir otra verificación.                                                                                             |
| SEG-53                        | Fotos de hasta 24 MP y ffmpeg/ffprobe solo leen archivos locales. Falta el límite de trabajos a la vez.                                                                       |
| EST-71                        | Responder o cerrar un caso de soporte pide el mismo acceso que leerlo y queda en la auditoría.                                                                                |
| ROB-51, ROB-54, UX-28 (parte) | Error con «Reintentar» y tirar para actualizar en Actividad, Sesiones, Seguridad, Passkeys, Tus denuncias, Restringidos, Mejores amigos, Planes y ajustes de Citas y Plus.    |
| UX-23                         | Sin autocorrector en puesto, convenio y habilidades al publicar una oferta.                                                                                                   |

Tras el repaso en el Mac (PR 34 y siguiente):

| Hallazgo       | Qué se ha hecho                                                                                                          |
| -------------- | ------------------------------------------------------------------------------------------------------------------------ |
| EST-22b        | La identidad se comprueba antes de pedir paquetes: un envío bloqueado no gasta claves.                                   |
| SEG-06b        | «Congelar ahora» apagado sin passkey ni contraseña; el error sale dentro de la hoja.                                     |
| EST-80, ROB-24 | Un envío fallido se repite con el mismo id: quien ya lo recibió no lo ve dos veces. La cola persistente queda pendiente. |
| SEG-65         | Denunciar en Citas a quien no tiene perfil responde igual y no guarda nada ni abre caso.                                 |
| ROB-39 (parte) | La conexión se cierra también si falla la clave de la base local.                                                        |

Tercera tanda:

| Hallazgo                     | Qué se ha hecho                                                                                                                                                                                                                                                                                                                                                                                                               |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EST-81                       | El motor deshace solo las claves que tocó (`restore`) y, si guardar falla, la memoria vuelve atrás: no queda por delante del disco.                                                                                                                                                                                                                                                                                           |
| Cruce de primeros mensajes   | Se conserva la sesión anterior con cada dispositivo (`previousSession`): si dos personas se escriben por primera vez a la vez, se leen los dos mensajes y los siguientes.                                                                                                                                                                                                                                                     |
| SEG-18                       | Las denuncias del chat (con mensajes en claro) se borran con cualquiera de las dos cuentas.                                                                                                                                                                                                                                                                                                                                   |
| EST-25                       | Las menciones a una cuenta y las que hizo se borran con ella.                                                                                                                                                                                                                                                                                                                                                                 |
| EST-67                       | Una sesión sin actividad en 30 días (ya no puede renovarse) se cierra en la pasada horaria.                                                                                                                                                                                                                                                                                                                                   |
| UX-15 (parte)                | Las pestañas de icono de Social son `tablist`/`tab`.                                                                                                                                                                                                                                                                                                                                                                          |
| EST-81b                      | Si falla el guardado al recibir, la sesión vuelve atrás y el sobre no se confirma: llega en la siguiente descarga.                                                                                                                                                                                                                                                                                                            |
| GRP-01                       | Quien es añadido a un grupo ya creado lo ve: un grupo desconocido vale si estamos dentro y lo manda un administrador o, si el grupo deja añadir a cualquiera, un miembro.                                                                                                                                                                                                                                                     |
| ROB-27                       | La bandeja se pagina con cursor (`GET /v1/messaging/messages?after=`): cien sobres retenidos por una identidad sin aceptar ya no tapan lo que llega después.                                                                                                                                                                                                                                                                  |
| ROB-28                       | Si falla la subida de claves de un solo uso el chat arranca igual; las claves creadas se guardan y se suben esas mismas en el siguiente arranque.                                                                                                                                                                                                                                                                             |
| ROB-28b                      | Si la subida de claves llegaba pero se perdía la respuesta, el lote quedaba apuntado y se volvía a publicar más tarde con claves ya repartidas                                                                                                                                                                                                                                                                                | Con claves de sobra en el servidor el lote apuntado se olvida                                                                                                                                        | Prueba en core/messaging                |
| EST-80b                      | El envío fallido solo se recordaba con la app abierta: tras cerrarla, repetirlo podía duplicar el mensaje                                                                                                                                                                                                                                                                                                                     | El envío en curso de cada chat se apunta en el móvil antes de salir y se repite con el mismo id                                                                                                      | Prueba en la app                        |
| EST-51                       | En el panel del dueño, pedidos y ventas de hoy salían de los 30 últimos pedidos                                                                                                                                                                                                                                                                                                                                               | Recuento y suma aparte desde la medianoche del restaurante                                                                                                                                           | Pruebas de Comida                       |
| ROB-36                       | Dos móviles con claves distintas se pisaban la copia del chat por turnos                                                                                                                                                                                                                                                                                                                                                      | Se recuerda qué copia se comprobó; si el servidor tiene otra, se vuelve a mirar antes de subir                                                                                                       | Prueba en la app                        |
| SEG-46 (parte)               | «Ocupado» revelaba a un desconocido que había otra llamada                                                                                                                                                                                                                                                                                                                                                                    | Solo se responde «ocupado» a un contacto aceptado. Que la llamada de un desconocido suene con aviso se deja como está: es el diseño de la pantalla                                                   | Prueba en la app                        |
| ROB-56 (parte)               | Inicio sin conexión salía casi en blanco, sin aviso                                                                                                                                                                                                                                                                                                                                                                           | Si falla la carga y no hay datos, lo dice y ofrece «Reintentar»                                                                                                                                      | Prueba en la app                        |
| ROB-61                       | Reintentar una publicación cuya respuesta se perdió daba «datos no válidos»                                                                                                                                                                                                                                                                                                                                                   | Publicar otra vez las mismas fotos devuelve la publicación que ya existe                                                                                                                             | Prueba en Social                        |
| SYNC-01                      | Un mensaje que llegaba mientras la app descargaba no se bajaba hasta el siguiente aviso (hasta 50 s tarde)                                                                                                                                                                                                                                                                                                                    | Si se pide otra descarga con una en marcha, se repite al terminar                                                                                                                                    | Prueba en la app; repaso en simuladores |
| ROB-23, ROB-57 (parte)       | Sin red el chat no arrancaba y no se podía leer el historial del móvil                                                                                                                                                                                                                                                                                                                                                        | Con estado guardado arranca igual; el alta del dispositivo y las claves se comprueban en la primera operación con red. Falta un aviso propio de «sin conexión» en la bandeja                         | Pruebas en core/messaging y en la app   |
| ROB-23b                      | Abierta sin red, la app no sabía de qué cuenta era la sesión: Mensajes se quedaba en «Preparando el cifrado…» e Inicio saludaba sin nombre                                                                                                                                                                                                                                                                                    | La cuenta se guarda en el llavero con la sesión y se restaura al abrir; con red se sustituye por la del servidor                                                                                     | Prueba en la app                        |
| SEG-64                       | Citas enseñaba la distancia exacta en kilómetros                                                                                                                                                                                                                                                                                                                                                                              | Se enseña por tramos («a menos de 5 km»). Decisión de Pau del 24-12                                                                                                                                  | Pruebas de Citas y de la app            |
| SEG-46 (resto)               | La llamada de un desconocido hacía sonar el móvil                                                                                                                                                                                                                                                                                                                                                                             | No suena: queda como perdida en Llamadas. Decisión de Pau del 24-12                                                                                                                                  | Prueba en la app                        |
| SEG-36                       | El propietario metía a cualquiera en el equipo de su empresa sin que la persona lo aceptara                                                                                                                                                                                                                                                                                                                                   | La persona recibe una invitación en «Mis empresas» y no entra ni figura con acceso hasta aceptarla; puede rechazarla. Migración de Trabajo `0005_invitaciones`. Decisión de Pau del 24-12            | Pruebas de Trabajo y de la app          |
| EST-45                       | Se podía borrar la cuenta con dinero en Banco: el saldo quedaba sin dueño                                                                                                                                                                                                                                                                                                                                                     | La baja se niega (`BALANCE_REMAINING`) mientras quede saldo en la cuenta o en una hucha, antes de borrar nada. Regla elegida el 24-12 (saldo cero); el sitio para cambiarla es `wallet.purgeAccount` | Pruebas de Cartera y del servidor       |
| SEG-28                       | «No llegó» devolvía el pedido entero al momento, sin que nadie lo mirase. Ahora es una incidencia: el restaurante la devuelve o dice que se entregó; si no está de acuerdo o no contesta en 24 h (`CLAIM_REVIEW_HOURS`), decide soporte desde el panel interno. Estado en `issues.status` (migración Comida `0010_incidencias`).                                                                                              |
| SEG-72 (resto)               | Ver el número de la tarjeta y «He sido yo» piden confirmar la identidad (`@RecentlyConfirmed`). Una cuenta recién abierta no transfiere a otros bancos hasta pasados 7 días (`EXTERIOR_WAIT_DAYS`, `BANK_EXTERIOR_WAIT_DAYS`; error `TRANSFER_WAIT`).                                                                                                                                                                         |
| Barras (Pau, 24-12)          | Al bajar, las barras de arriba y de abajo se enganchaban y rebotaban: plegarlas cambia el alto de la lista y ese cambio se leía como un desplazamiento. Ahora cuenta el recorrido seguido en un sentido y no se escucha mientras se mueven (`shell/chrome.ts`).                                                                                                                                                               |
| Pendientes (Pau, 24-12)      | Un texto escrito sin conexión daba «No se ha enviado» y había que repetirlo. Ahora queda en el chat como «Pendiente» y sale solo, en orden, cuando vuelve la conexión, también tras cerrar la app (`pending` en las preferencias del chat, `runtime.flushPending`). Si el servidor lo rechaza no se insiste: se reintenta a mano o se descarta.                                                                               |
| Social e Inicio (Pau, 24-12) | El feed de Social tenía tres filas de navegación (pestañas, título, modos). Los modos «Para ti · Siguiendo · Amigos» van ahora en la cabecera, en el sitio del título (`shell/HeaderTabs`). En Inicio, «Para ti» enseña tres publicaciones dentro de la página y un botón a Social; ya no se abre a pantalla completa al tirar del final (se quita `useOnScreenPull`).                                                        |
| Barra inferior (Pau, 24-12)  | Con tantos pilares la barra no daba más de sí. Ahora enseña cuatro, dos a cada lado de un botón central redondo que abre «Más de LUMEN» con el resto de pilares y Mensajes, Notificaciones, Buscar y Ajustes. Los huecos son fijos: Inicio y Social a la izquierda, Comida y Tienda a la derecha (Banco ocupa el de la Tienda hasta que exista). Orden de preferencia en `shell/mainBar.ts`; `TabBar` acepta `center`.        |
| SEG-52 (preparado)           | Panel interno con doble control, apagado hasta que haya una segunda persona de seguridad (`STAFF_DUAL_CONTROL`): una invitación no sirve hasta que la aprueba otra persona de seguridad; nadie aprueba accesos de quien invitó o le invitó, ni antes de llevar 7 días. Siempre activo: página «Personal» con el equipo, invitaciones y baja de un miembro (cierra sus sesiones). Migración `0001_doble-control` del personal. | Pruebas del personal 11/11, e2e del panel 4/4, panel 10/10                                                                                                                                           |
| Menús superpuestos           | Las pestañas de sección y el título de cada portada van sobre el contenido y se deslizan fuera (`sliding`, hilo nativo): el cuerpo ya no cambia de alto ni da un salto al esconderse. La barra de abajo sigue plegando su alto con un valor propio.                                                                                                                                                                           | App 369/369                                                                                                                                                                                          |
| Menú en órbita (Pau, 24-12)  | El botón central abre `shell/OrbitMenu`: el resto de pilares y lo de la cuenta en círculo alrededor del logo de LUMEN, saliendo del centro; el radio se ajusta al ancho, textos con tope de escala, «reducir movimiento» sin animación, tocar fuera o el logo cierra.                                                                                                                                                         | App 369/369                                                                                                                                                                                          |

Siguen abiertos: cola de salida persistente del chat,
saldos materializados de EST-42, SEG-01 (requisito de lanzamiento) y el resto de la lista de medios
(`serie5-medios-abiertos.md` en el Mac).

### Social con el diseño de Órbita (D-141)

Pau, 23-12: «copia orbita al 100% en diseño en todo lo social». Social lleva ahora una piel propia
(`orbitaSkin` en `@lumen/ui`, aplicada con `shell/SocialTheme` a todas sus rutas) que cambia colores,
letra (Inter y Space Grotesk), iconos y forma de los controles sin tocar el resto de pilares.

| Pantalla              | Estado   | Notas                                                                                                                                                             |
| --------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Barra inferior        | hecho    | Plana, 5 iconos sin texto (inicio, buscar, crear, reels, perfil). Falta la foto en «perfil».                                                                      |
| Portada               | hecho    | Marca con punto, corazón y enviar, fila de historias con anillos, publicación de borde a borde.                                                                   |
| Publicación           | hecho    | Autor con insignia, contador y puntos del carrusel, acciones 26/25/24, hora al pie.                                                                               |
| Explorar              | hecho    | Buscador y categorías arriba, rejilla con separación de 2 px.                                                                                                     |
| Perfil propio y ajeno | hecho    | Foto de 88, cifras, botones pequeños, destacadas de 62 y pestañas de iconos.                                                                                      |
| Reels                 | hecho    | Fondo negro, pestañas subrayadas, columna de acciones con contadores.                                                                                             |
| Historias             | hecho    | Cabecera con nombre y hora, respuesta en pastilla sobre la foto.                                                                                                  |
| Comentarios           | hecho    | Fila con nombre, hora y corazón pequeño; caja en pastilla con «Publicar».                                                                                         |
| Guardados             | hecho    | Colecciones en dos columnas con portada; al tocar una, su rejilla.                                                                                                |
| Actividad             | hecho    | Lleva la piel y filtros por tipo (me gusta, comentarios, menciones, seguidores).                                                                                  |
| Crear                 | en curso | Sobre oscuro, «Siguiente» en la cabecera y modos al pie. La galería propia de cuatro columnas necesita un permiso nuevo (galería); sigue el selector del sistema. |
| Hoja de compartir     | hecho    | Personas en rejilla de cuatro con marca, copiar enlace y guardar como botones pequeños.                                                                           |

### Barra única y títulos de marca (D-142)

Pau, 23-12, tras probar Social con el diseño de Órbita: la barra inferior no debe cambiar al entrar
en un pilar y el estilo de título de Social se usa en todas las páginas. Hecho: barra única con los
pilares, secciones de cada pilar en pestañas bajo la cabecera y títulos «pilar.» en todas las portadas.

### Anuncios con compra dentro de Reels (D-150)

Pau, 24-12: estilo TikTok Shop, con un anuncio en formato reel cada cierto número de vídeos, de algo
que le guste a quien mira.

| ID     | Estado   | Qué hay y qué falta                                                                                                                                                                                                                                                                          |
| ------ | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EMP-06 | en curso | Anuncio cada 8 reels con su plato y «Comprar», motivo y «No volver a verlo», y alta, pausa y cifras desde el panel del restaurante. Con la Tienda (D-151) también se anuncian productos y se cobra comisión por venta. Falta: comisión en Comida, presupuesto y duración, y revisión previa. |

### Tienda (D-151)

Pau, 24-12: una tienda estilo TikTok Shop en toda la app, con el mismo patrón que los demás pilares.

| ID     | Estado   | Qué hay y qué falta                                                                                                                                                 |
| ------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TIE-01 | hecho    | Portada con productos en dos columnas, búsqueda, ocho categorías, orden y guardados.                                                                                |
| TIE-02 | hecho    | Ficha con fotos, opciones, envío, devolución, tienda y denuncia.                                                                                                    |
| TIE-03 | hecho    | Carrito de varias tiendas y un solo pago con el saldo de LUMEN.                                                                                                     |
| TIE-04 | hecho    | Pedidos con seguimiento, cancelación, recepción y devolución en 14 días.                                                                                            |
| TIE-05 | hecho    | Opiniones solo de quien lo ha recibido, sin su nombre.                                                                                                              |
| TIE-06 | en curso | Avisos de envío, venta y devolución dentro de LUMEN. Falta: notificación con la app cerrada.                                                                        |
| TIE-07 | en curso | Abrir y editar la tienda con la identidad verificada. Falta: datos legales del vendedor profesional (artículo 30 de la DSA), obligatorio antes de abrir al público. |
| TIE-08 | hecho    | Productos con fotos, opciones y existencias, y quitarlos de la venta.                                                                                               |
| TIE-09 | en curso | Pedidos de la tienda: enviar, rechazar y aceptar devoluciones. Falta: transportistas reales y etiquetas de envío.                                                   |
| TIE-10 | hecho    | Cobros con comisión del 10 %, y 5 % más si la venta viene de un anuncio.                                                                                            |

### Auditoría de Mensajes y llamadas (D-160)

Pau, 24-12: diez rondas en cada ámbito, encontrar y arreglar.

| Ronda | Qué se ha arreglado                                                                                                                                                                                                                                                                                                         |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Servidor: el canal de avisos aguanta mensajes rotos. Chat: bandeja de salida, grupos que siguen funcionando si falla un miembro, solicitudes de grupo, copia completa y base atada a la cuenta. Llamadas: sin micrófono abierto al colgar, clave solo de quien creó el enlace, tono, franja para volver y motivo del final. |

### Auditoría de la parte común: Inicio, menús, avisos y búsqueda (D-170)

Pau, 24-12: diez rondas por ámbito, con lo encontrado arreglado.

| Ronda | Estado   | Qué hay y qué falta                                                                                                                                                                                                                                                                                                                                                                                      |
| ----- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | en curso | 93 hallazgos en accesibilidad, datos, privacidad, fallos de red y seguridad. Arreglados: avisos que se daban por vistos sin enseñarse, datos de una cuenta que quedaban al entrar otra, peticiones colgadas, pantallas en blanco al fallar, menús y mensajes que el lector de pantalla no oía, y ajustes del teléfono que no se respetaban. Falta: repetir interfaz, uso, rendimiento, código y pruebas. |

### Auditoría del servidor, el panel interno y el soporte (D-180)

Pau, 24-12: diez rondas por ámbito, una detrás de otra, con lo encontrado arreglado.

| Ronda | Estado | Qué hay y qué falta                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | hecha  | Diez enfoques. Arreglados en cuatro tandas (PR 46, 53, 56 y 57): tareas de fondo a la vista, copias que se comprueban, vídeo y subidas sin agotar la memoria; una medida no pisa a otra más grave, dos personas no deciden a la vez, los avisos de menores van primero, borrar la cuenta limpia moderación; cada acceso del personal dice de qué caso es y se anota antes de actuar; soporte no puede cerrar sin leer lo último, y el panel entero confirma lo delicado, explica los errores y funciona con teclado, en el móvil y con zoom. Además: la app tolera un servidor más nuevo, cada respuesta se compara con el contrato, el canal en directo tiene topes, el arranque va en paralelo, hay llave de reserva para el panel e índices para la cola, y los textos legales cuentan los siete pilares. Las denuncias de ofertas llegan a la cola común y los avisos de contenido ilegal se pueden retirar y se contestan por correo. Para la ronda 2: interruptor de apagado de un pilar desde el panel (hoy hay que volver a desplegar, TRV-18), miniaturas y doble control en cierres y verificaciones. |
| 2     | hecha  | Tres enfoques (adversario, uso real del panel y operación), 39 hallazgos, todos arreglados (D-183): avisos y reclamaciones que se pisaban, llaves del personal, borradores y navegación del panel, formularios que no decían qué faltaba, devoluciones que fallaban en silencio, bases mudas, copias que no se podían restaurar y clave maestra equivocada.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| 3     | hecha  | Lo aplazado de las dos primeras (D-184): pausar un pilar desde el panel, miniaturas en Social, doble control en cierres y verificaciones, y cuentas propias del equipo. Después, tres enfoques (regresión, ciclo de los datos y personas), 36 hallazgos: un cierre propuesto restringe con motivos y se puede reclamar, nadie lleva un caso que le afecta, con Banco en pausa no se cobra en ningún pilar, ningún archivo borrado se queda sin dueño, el dinero va antes que los archivos en las tareas, la ayuda de la app dice si no ha cargado y no reinicia el plazo, el panel mueve el foco y anuncia resultados, y el CI va repartido. Falta de Pau: titular y correo de contacto para las páginas legales.                                                                                                                                                                                                                                                                                                                                                                                               |
| 4     | hecha  | Tres enfoques (actualizar con datos dentro, contrato de la API y aspecto del panel), 37 hallazgos sin ninguno grave (D-185): restaurar copias de antes de un módulo nuevo, migraciones que esperan a una tabla en uso y que no se pueden cambiar una vez publicadas; reintentos que no duplican en soporte ni en accesos, fechas imposibles, límites que dicen cuánto falta; en el panel, «Siguiente caso» que no se atasca, borradores que guardan también la decisión, enlaces que no se pierden al entrar y tablas que no esconden los botones.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| 5     | hecha  | Calidad de las pruebas (107 roturas a propósito: 77 no las veía nadie; ahora sí, con 25 pruebas nuevas), versiones viejas de la app y máquina de 512 MB. Doce fotos grandes a la vez, o una contraseña de dos pasos y unas fotos, ya no tumban el servidor. Un caso con cierre propuesto no se pierde si prospera la reclamación de quien denunció, y «Siguiente caso» salta los que tiene que llevar otra persona. La app sabe pedir que se actualice. Un error pasado directamente al registro ya no escribe su mensaje.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| 6     | hecha  | Regresión, accesibilidad y textos legales, y operación (D-187). Una cuenta cerrada ya no vende ni ofrece empleo; el estado del servicio enseña lo que falla; los fallos del registro dicen qué base y por qué sin escribir datos de nadie; las subidas y las contraseñas tienen cola con tope; el panel avisa antes de cerrar la sesión y cada botón dice a quién afecta; los correos de decisiones no se pierden; los textos legales dicen lo que de verdad se hace, y las alertas se prueban en el CI.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| 7     | hecha  | Medidas de moderación en todos los pilares, muchos datos y repaso de la ronda 6 (D-188). Un restaurante de una cuenta cerrada ya no cobra pedidos, nadie paga a una cuenta cerrada y devolver algo retirado no enseña lo que estaba archivado. Borrar una cuenta con cientos de publicaciones pasa de minutos a segundos, y las tareas de cada hora ya no leen bases enteras. Un correo que falla no repite el de los demás y un pilar en pausa no parece averiado.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| 8     | hecha  | Carreras en moderación, simulacros de avería y repaso de la ronda 7 (D-189). Dos personas que deciden a la vez ya no se pisan, perder la llave del panel tiene salida, y tras restaurar una copia se vuelven a borrar las cuentas que pidieron la baja. Soporte puede echar a un intruso de una cuenta robada, las reseñas se pueden denunciar y retirar, y hay guías para averías, incidentes y peticiones de datos.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| 9     | hecha  | Repaso de la ronda 8, servidor que se duerme y vuelta atrás de versiones (D-190); 26 hallazgos, ninguno alto. Lo que se quedaba a medias al pararse el servidor se retoma, las medidas de moderación unidas no se pierden y se lee lo que se denunció aunque lo cambien. El panel avisa si el servidor está despertando o es de otra versión.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| 10    | hecha  | Repaso de la ronda 9, rincones sin mirar y una jornada entera del equipo en el panel (D-191); 24 hallazgos, ninguno alto. Una baja negada ya no se cumple sola más tarde, un archivo a medio subir no sobrevive a la cuenta, de todo lo denunciado se guarda lo que decía, un equipo de dos siempre tiene quien decida, y el panel enseña las reclamaciones que esperan, los accesos pedidos y quién decidió cada caso. Si soporte no devuelve un pedido que no llegó, quien reclamó lee por qué.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

### Auditoría de cuentas, acceso y privacidad (D-192, D-193)

Pau, 24-12: diez rondas por ámbito, una detrás de otra, con lo encontrado arreglado.

| Ronda | Estado | Qué hay y qué falta                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | hecha  | Diez enfoques, 158 hallazgos. Arreglados: entrar con dos pasos ya no deja la pantalla en blanco, correo y teléfono que se pueden cambiar, códigos separados por uso, recuperación que caduca y avisa siempre, alta que se retoma donde quedó, cuenta congelada con salida, copia de datos con el historial de la cuenta, errores que el lector de pantalla lee y pantallas que caben a 320 px. Falta para las siguientes: motivo y reclamación de una cuenta cerrada, contraseñas comunes, sesión que sobrevive a desinstalar en iPhone, soporte sin sesión y cambiar el @usuario.                                                                                |
| 2     | hecha  | Tres enfoques (adversario, personas, promesas), 32 hallazgos (D-193). Arreglados: recuperar echa al ladrón que cambió el correo, dos recuperaciones a la vez no se anulan, foto dudosa que mira una persona, salida al reactivar cuando la passkey está en el móvil perdido, menú, casillas e interruptores con teclado, consentimientos que se guardan al tocarlos, reenviar el código al confirmar, precio al cambiar de nivel de Plus y doce textos que prometían lo que no se hace. Falta: que Social y Citas apliquen los modos y su privacidad, los cruces entre modos, la copia de datos completa y lo que queda tras la baja en Trabajo, Tienda y Comida. |
