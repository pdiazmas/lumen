# Modelo de amenazas · Social (fase 3, STRIDE)

Alcance: perfil social, seguir, cuentas privadas, solicitudes y mejores amigos (SOC-01 a SOC-03). Datos sintéticos.

| Amenaza                  | Ejemplo                                                 | Mitigación                                                                                                             |
| ------------------------ | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Elevación de privilegios | Ver las listas o el contenido de una cuenta privada     | El servidor decide con `locked`: solo la dueña y quien la sigue con la solicitud aceptada; el resto recibe 403.        |
| Elevación de privilegios | Aceptar solicitudes de otra cuenta o editar otro perfil | Las rutas solo actúan sobre la cuenta de la sesión; no hay identificador de cuenta propia en la entrada.               |
| Divulgación              | Saber quién está en tus mejores amigos                  | La lista solo se lee con la sesión de su dueño; ninguna ruta dice a alguien en qué listas está.                        |
| Divulgación              | Ver el perfil de quien te ha bloqueado                  | Perfil, seguir y listas responden 404 si hay bloqueo en cualquier sentido o la cuenta está congelada.                  |
| Manipulación             | Seguir a alguien tras un bloqueo                        | Al bloquear se borran el seguimiento en los dos sentidos y las listas; seguir de nuevo falla mientras dure el bloqueo. |
| Manipulación             | Enlace malicioso en la biografía                        | Solo `https` con dominio válido, sin usuario ni contraseña, 200 caracteres como máximo; la app lo muestra como texto.  |
| Denegación de servicio   | Seguir y dejar de seguir en bucle                       | 200 cambios por hora y cuenta, además del límite general.                                                              |
| Divulgación              | Enumerar seguidores de golpe                            | Páginas de 50 con cursor opaco validado; un cursor mal formado devuelve 400.                                           |
| Divulgación              | Datos del perfil tras borrar la cuenta                  | Borrar la cuenta borra perfil, seguimientos y listas (NUC-24).                                                         |

Pendiente: fotos de perfil sin metadatos (SEC-31, t022) y seguidores inactivos (SOC-27).
