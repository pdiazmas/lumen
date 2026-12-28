# Modelo de amenazas · Moderación y panel interno (fase 5, STRIDE)

Alcance: denuncias, cola única de moderación, decisiones y reclamaciones (TRV-07, CUM-02) y el panel
del personal con sus colas y su registro (TRV-11, TRV-22, SEC-21). Datos sintéticos.

## Denuncias y decisiones

| Amenaza                | Ejemplo                                           | Mitigación                                                                                                                                          |
| ---------------------- | ------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Suplantación           | Denunciar en nombre de otra persona               | La cuenta que denuncia sale siempre de la sesión. Una persona solo cuenta una vez por caso (índice único).                                          |
| Denegación de servicio | Inundar la cola con denuncias o avisos falsos     | Límites por hora en denunciar, reclamar y avisar; varias denuncias se juntan en un caso. El aviso público de la DSA, 10 por hora.                   |
| Manipulación           | Retirar contenido ajeno con denuncias coordinadas | Nada se retira solo: la revisión automática solo prioriza y decide siempre una persona (D-97).                                                      |
| Divulgación            | Saber quién te ha denunciado                      | La persona afectada solo ve la decisión y sus motivos, nunca quién denunció. Quien denuncia solo ve el resultado, no los motivos escritos.          |
| Divulgación            | Leer chats cifrados para moderarlos               | El servidor no puede leerlos (SEC-18): solo llegan los mensajes que la persona que denuncia adjunta desde su móvil, y se guardan cifrados en Citas. |
| Repudio                | Negar una decisión tomada                         | Cada decisión guarda quién la tomó, cuándo, el fundamento y los motivos; además queda en el registro de accesos.                                    |
| Elevación              | Reclamar una decisión ajena o fuera de plazo      | Solo reclama una persona implicada, una vez por decisión y dentro de los 6 meses. La resuelve otra persona distinta de quien decidió.               |
| Manipulación           | Reabrir o revertir medidas sin control            | Revocar deshace la medida con el mismo ejecutor del pilar y añade una decisión «sin infracción» con la resolución.                                  |

## Panel del personal

| Amenaza      | Ejemplo                                                      | Mitigación                                                                                                                                           |
| ------------ | ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Suplantación | Robar la contraseña o la passkey sincronizada de alguien     | Solo llaves físicas ligadas a un aparato, sin copia en la nube y con verificación del usuario. No hay contraseñas (D-100).                           |
| Suplantación | Darse de alta sin invitación                                 | El alta exige una invitación de un solo uso de seguridad, guardada solo como huella con clave; la primera solo si no hay nadie.                      |
| Suplantación | Reutilizar un token de sesión robado                         | 8 h como máximo y 30 min sin uso; guardado como huella con clave; cerrar sesión lo invalida. El token no sale de la pestaña.                         |
| Elevación    | Un rol usa colas que no le tocan                             | Permisos por rol comprobados en el servidor en cada ruta (`StaffGuard`), no en el menú.                                                              |
| Divulgación  | Curiosear la ficha de cualquier persona                      | Sin un acceso temporal ligado a un caso abierto no hay ficha; el contacto exige aprobación de otra persona de seguridad (D-101).                     |
| Repudio      | Borrar el rastro de una consulta                             | Registro de solo añadir: un disparador impide UPDATE, DELETE y TRUNCATE y cada línea lleva un MAC encadenado; el panel avisa si la cadena no cuadra. |
| Manipulación | XSS en el panel para robar la sesión                         | CSP con nonce por petición y `strict-dynamic`, sin `unsafe-inline` ni `unsafe-eval`; React escapa todo el texto que viene del servidor.              |
| Manipulación | Incrustar el panel en otra web (clickjacking)                | `frame-ancestors 'none'` y `X-Frame-Options: DENY`.                                                                                                  |
| Divulgación  | El panel aparece en buscadores o filtra la URL de referencia | `robots: noindex` y `Referrer-Policy: no-referrer`. CORS del servidor solo acepta los orígenes del panel configurados.                               |
| Elevación    | Encender un pilar desde el panel                             | Activación por fases es de solo lectura (D-98).                                                                                                      |

## Pendiente

- Ver fotos y vídeos de un caso con acceso temporal y sin descarga (D-104).
- Clasificador de imágenes (D-69) y formulario web del canal de la DSA (D-103).
