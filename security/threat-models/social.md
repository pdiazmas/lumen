# Modelo de amenazas · Social (fase 3, STRIDE)

Alcance: perfil social, seguir, cuentas privadas, solicitudes, mejores amigos, publicaciones, feed, interacción, guardados, etiquetas y menciones (SOC-01 a SOC-04, SOC-11, SOC-17, SOC-30). Datos sintéticos.

| Amenaza                  | Ejemplo                                                     | Mitigación                                                                                                                             |
| ------------------------ | ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Elevación de privilegios | Ver las listas o el contenido de una cuenta privada         | El servidor decide con `locked`: solo la dueña y quien la sigue con la solicitud aceptada; el resto recibe 403.                        |
| Elevación de privilegios | Aceptar solicitudes de otra cuenta o editar otro perfil     | Las rutas solo actúan sobre la cuenta de la sesión; no hay identificador de cuenta propia en la entrada.                               |
| Divulgación              | Saber quién está en tus mejores amigos                      | La lista solo se lee con la sesión de su dueño; ninguna ruta dice a alguien en qué listas está.                                        |
| Divulgación              | Ver el perfil de quien te ha bloqueado                      | Perfil, seguir y listas responden 404 si hay bloqueo en cualquier sentido o la cuenta está congelada.                                  |
| Manipulación             | Seguir a alguien tras un bloqueo                            | Al bloquear se borran el seguimiento en los dos sentidos y las listas; seguir de nuevo falla mientras dure el bloqueo.                 |
| Manipulación             | Enlace malicioso en la biografía                            | Solo `https` con dominio válido, sin usuario ni contraseña, 200 caracteres como máximo; la app lo muestra como texto.                  |
| Denegación de servicio   | Seguir y dejar de seguir en bucle                           | 200 cambios por hora y cuenta, además del límite general.                                                                              |
| Divulgación              | Enumerar seguidores de golpe                                | Páginas de 50 con cursor opaco validado; un cursor mal formado devuelve 400.                                                           |
| Divulgación              | Datos del perfil tras borrar la cuenta                      | Borrar la cuenta borra perfil, seguimientos, listas, publicaciones, fotos, me gusta, comentarios y guardados (NUC-24).                 |
| Divulgación              | Ubicación o cámara en los metadatos de una foto             | El servidor recodifica cada foto a JPEG sin metadatos (además del móvil); se comprueba en las pruebas con EXIF y GPS.                  |
| Manipulación             | Subir un archivo que no es imagen (SVG, HTML, políglota)    | Solo JPEG, PNG y WebP, decodificados y recodificados; 15 MB y 50 megapíxeles como máximo; se sirven como image/jpeg.                   |
| Divulgación              | Ver fotos o publicaciones de una cuenta privada o bloqueada | Cada foto, publicación, comentario y lista pasa por la misma regla de visibilidad; lo que no se ve responde 404.                       |
| Elevación de privilegios | Publicar con fotos ajenas o cambiar las de otro carrusel    | Solo fotos propias sin usar; al editar, el carrusel debe tener exactamente las mismas fotos; editar o borrar exige ser el autor.       |
| Divulgación              | Saber qué guarda otra persona                               | Guardados y colecciones solo se leen con la sesión de su dueño; nadie ve quién guarda qué.                                             |
| Manipulación             | Mencionar en masa o a quien te ha bloqueado                 | Las menciones solo avisan a cuentas activas sin bloqueo; comentar tiene límite de 300 por hora.                                        |
| Denegación de servicio   | Subidas que consumen CPU al recodificar                     | 120 subidas por hora y cuenta, tope de píxeles y de tamaño antes de decodificar del todo.                                              |
| Divulgación              | Token en la dirección de una imagen                         | Las fotos se piden con la sesión en la cabecera; en web se bajan con fetch y se muestran en local (regla 8).                           |
| Divulgación              | Ver una historia de «Mejores amigos» sin estar en la lista  | El servidor filtra por público en cada lectura (fila, perfil, historia suelta, destacada y foto); lo que no se puede ver responde 404. |
| Divulgación              | Ver historias caducadas                                     | A las 24 horas solo las ve la autora, salvo que estén en una destacada y quien mira pueda ver el perfil y entre en su público.         |
| Divulgación              | Saber quién ha visto o respondido una historia ajena        | Vistas, votos por persona y respuestas solo se leen con la sesión de la autora; sin cuentas bloqueadas.                                |
| Manipulación             | Votar varias veces o votar en la propia historia            | Un voto por persona (clave primaria), solo en historias activas y ajenas.                                                              |
| Manipulación             | Sticker de enlace a `javascript:` o `http:`                 | Solo `https` validado con el mismo esquema que la biografía.                                                                           |
| Elevación de privilegios | Meter historias ajenas en una destacada                     | Solo historias propias; si no, 404 y no se guarda nada.                                                                                |

Pendiente: moderación de imágenes (SOC-36), seguidores inactivos (SOC-27) y recodificación de vídeo (t024).
