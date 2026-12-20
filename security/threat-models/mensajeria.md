# Modelo de amenazas · Mensajería (fase 2, STRIDE)

Alcance: chat individual cifrado, directorio de claves, cola de sobres, canal en tiempo real y copia cifrada. Datos sintéticos.

| Amenaza                  | Ejemplo                                  | Mitigación                                                                                                                                       |
| ------------------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Suplantación             | El servidor publica claves falsas        | Número de seguridad y QR (SEC-17); una identidad nueva bloquea el envío hasta que el usuario la acepta.                                          |
| Suplantación             | Mensaje de sincronización falso          | Solo se acepta `conversationWith` si el remitente es la propia cuenta.                                                                           |
| Manipulación             | Repetir un mensaje inicial               | libsignal detecta duplicados; la prekey de último recurso guarda las bases usadas.                                                               |
| Manipulación             | Contenido descifrado malicioso           | Se valida con zod estricto igual que una entrada del servidor; la copia restaurada también.                                                      |
| Divulgación              | El servidor lee los chats                | Cifrado de extremo a extremo; el servidor guarda sobres opacos con relleno a 160 bytes y los borra al confirmar la entrega (SEC-18).             |
| Divulgación              | Robo del móvil                           | Base de datos local con SQLCipher; la clave vive en el llavero (solo este dispositivo, desbloqueado).                                            |
| Divulgación              | Robo de la copia en S3                   | Cifrada en el móvil (XChaCha20-Poly1305) con contexto atado a la cuenta; la clave nunca sale del móvil salvo en el código que apunta el usuario. |
| Divulgación              | Token en la URL del canal en tiempo real | El token va en el primer mensaje; si no llega en 5 s, se cierra.                                                                                 |
| Denegación de servicio   | Agotar las prekeys de alguien            | 60 peticiones de claves por minuto; prekey de último recurso; reposición automática al bajar de 20.                                              |
| Denegación de servicio   | Copias enormes o en bucle                | 2 GiB máximo en flujo, 10 por hora.                                                                                                              |
| Elevación de privilegios | Escribir a quien te ha bloqueado         | El servidor responde «no encontrado» igual para bloqueos y cuentas inactivas.                                                                    |

Pendiente: remitente sellado, grupos (Sender Keys), adjuntos y llamadas.
