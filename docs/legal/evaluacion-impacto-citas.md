# Evaluación de impacto de datos · Citas

Evaluación de impacto relativa a la protección de datos (EIPD) del pilar Citas, según el artículo 35 del RGPD y la LOPDGDD (CUM-01). Es el borrador técnico de la fase 4. El delegado de protección de datos tiene que revisarlo y firmarlo antes de abrir Citas al público.

- Versión: 2026-12-26
- Alcance: perfil, Descubrir, likes, matches, chat, seguridad en la cita, denuncias, visibilidad, ocultarse de contactos y planes (CIT-01 a CIT-38 hechos en la fase 4).
- Datos de prueba: solo sintéticos (SEC-38).

## 1. Por qué hace falta

Citas trata a gran escala datos que revelan la orientación sexual: el género propio y a quién se quiere ver. Son categoría especial del artículo 9 del RGPD. También perfila a las personas para recomendarlas en Descubrir y usa una ubicación aproximada. Según las listas de la AEPD, cualquiera de estos tres motivos basta para exigir una EIPD.

## 2. Descripción del tratamiento

| Dato                                                       | Para qué                                                  | Dónde vive                                                              | Base legal                                                   |
| ---------------------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------- | ------------------------------------------------------------ |
| Género e intención                                         | Enseñar el perfil y casar preferencias                    | Base `lumen_citas`, cifrados a nivel de campo                           | Consentimiento explícito (art. 9.2.a)                        |
| A quién quiere ver, edad, distancia e intenciones buscadas | Descubrir (CIT-05, CIT-34)                                | Base `lumen_citas`; género e intenciones, cifrados                      | Consentimiento explícito (art. 9.2.a)                        |
| Fotos y notas de voz del perfil                            | Enseñar el perfil                                         | Almacenamiento de objetos, sin metadatos (SEC-31) y cifradas            | Consentimiento explícito (art. 9.2.a)                        |
| Fecha de nacimiento                                        | Comprobar la mayoría de edad y enseñar la edad            | Base `lumen_citas`. Solo la ve su dueño                                 | Contrato (art. 6.1.b) y obligación legal de edad (CUM-12)    |
| Profesión, ciudad y respuestas en texto                    | Enseñar el perfil                                         | Base `lumen_citas`                                                      | Contrato (art. 6.1.b)                                        |
| Ubicación en cuadrícula de unos 5 km                       | Distancia por tramos                                      | Base `lumen_citas`. Nunca se devuelve                                   | Consentimiento (permiso del móvil)                           |
| Último día en que se abrió Citas                           | No enseñar a gente nueva a quien lleva 30 días sin entrar | Base `lumen_citas`. Solo el día; se avisa en Ajustes de Citas           | Contrato (art. 6.1.b)                                        |
| Likes, pases y matches (y los terminados, 30 días)         | Funcionamiento de Citas                                   | Base `lumen_citas`                                                      | Contrato (art. 6.1.b)                                        |
| Mensajes del chat                                          | Hablar con los matches                                    | Solo en los móviles, con cifrado de extremo a extremo (SEC-18)          | Contrato. El servidor no los puede leer                      |
| Cita (con quién, dónde y cuándo)                           | Seguridad en la cita (CIT-23)                             | Solo en el móvil (llavero) y en el chat cifrado con el contacto elegido | Consentimiento                                               |
| Denuncias y mensajes adjuntos                              | Moderación (CIT-24, TRV-22)                               | Base `lumen_citas`                                                      | Interés legítimo en la seguridad (art. 6.1.f) y DSA (CUM-02) |
| Teléfonos de la agenda                                     | Ocultarse de los contactos (CIT-36)                       | No se guardan. Solo a qué cuentas te ocultas                            | Consentimiento (permiso de contactos)                        |
| Plan                                                       | Ventajas de pago (CIT-30)                                 | Base `lumen_citas`                                                      | Contrato                                                     |

Quién trata los datos: LUMEN, como responsable. El almacenamiento de objetos y la base de datos son contenedores portables (S3 compatible y PostgreSQL) y en la versión de prueba alojada los llevan Render (servidor) y Neon (base de datos y archivos), los dos en Fráncfort; los códigos salen por Brevo (correo) y Twilio (SMS). Solo hay datos de prueba (SEC-38), y antes de tratar datos reales hace falta un contrato del artículo 28 con cada uno. La verificación de identidad usa un proveedor simulado (D-15), y el real será un encargado con contrato del artículo 28.

## 3. Necesidad y proporcionalidad

- **Minimización.** Nombre, usuario y verificación viven en la identidad y no se copian en Citas. La ubicación se redondea en el móvil a 1 km y se guarda en una cuadrícula de unos 5 km. Los teléfonos de la agenda no se guardan. A los demás no se les da la fecha de nacimiento, solo la edad.
- **Limitación de la finalidad.** Los datos de Citas no salen del pilar (regla 6 y NFR-09). Social, Trabajo y los demás no los pueden leer: es otra base de datos, y los pilares no se importan entre sí, lo que comprueba el lint.
- **Exactitud.** La persona edita su perfil y sus preferencias cuando quiere.
- **Conservación.**
  - Lo que el perfil deja de usar se borra al guardar.
  - Las subidas sin usar se borran a las 24 horas.
  - Al borrar el perfil se borran también sus likes, matches, fotos y notas de voz. Queda a quién se separó (match deshecho o denuncia), para que no vuelvan a cruzarse. Al borrar la cuenta se borra todo (NUC-24), salvo un rastro cifrado de un año si hubo una denuncia, un bloqueo, un match deshecho o una retirada: con quién, las huellas de los contactos de las dos personas y hasta cuándo dura la retirada. Sin él, borrar la cuenta y volver bastaría para llegar otra vez a quien denunció. La retirada heredada caduca con el rastro, se le dice a la persona y puede reclamarla en Soporte.
  - La fecha de nacimiento y el género de un perfil borrado se guardan, cifrados, 30 días: así rehacerlo no sirve para cambiar de edad. La persona ya ha retirado el consentimiento, y el género es un dato sensible: la base legal la tiene que validar quien sea delegado de protección de datos.
  - De los likes gastados se apunta solo cuándo: un día, y siete los destacados. Si se borra la cuenta, siete días bajo la huella de sus contactos, para que volver no dé otros. También está por validar.
  - Las fotos y notas de voz de un perfil denunciado se guardan 30 días para poder revisar la denuncia.
  - Con quién hubo match se guarda 30 días más, solo para poder denunciar a quien ya no se ve.
  - Las denuncias se conservan para la moderación y se borran con la cuenta de quien denuncia.
- **Derechos.**
  - Acceso y rectificación desde «Así te ven» y desde Editar.
  - Supresión con «Borrar perfil» en Ajustes de Citas, o borrando la cuenta.
  - Retirar el consentimiento es borrar el perfil.
  - Los datos de Citas van en «Descargar mis datos» (portabilidad).
- **Consentimiento explícito.** Para crear el perfil hay que marcar una casilla que dice qué datos sensibles se usan, que solo sirven para Citas, que se guardan cifrados y cómo se retira. Viene desmarcada. El servidor rechaza el alta sin ella y guarda la fecha y la versión del texto (NUC-23, D-91).

## 4. Riesgos y medidas

| Riesgo para las personas                                                  | Probabilidad sin medidas | Impacto  | Medidas                                                                                                                                                                                                                                                                                                                 | Riesgo residual |
| ------------------------------------------------------------------------- | ------------------------ | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------- |
| Revelar la orientación por una filtración de la base o del almacenamiento | Media                    | Muy alto | Género, intención, a quién quiere ver e intenciones buscadas cifrados a nivel de campo con XChaCha20-Poly1305. Cada valor va ligado a su cuenta. Fotos y notas de voz cifradas antes de subirlas. La clave maestra de Citas es distinta de la de identidad y solo vive en el gestor de secretos (SEC-15, SEC-16, D-90). | Bajo            |
| Localizar a alguien por la distancia                                      | Media                    | Alto     | Ubicación redondeada a unos 1 km en el móvil y guardada en una cuadrícula de unos 5 km, distancia por tramos, nunca coordenadas y 12 cambios por hora (D-77, D-229).                                                                                                                                                    | Bajo            |
| Suplantación o menores en Citas                                           | Alta                     | Alto     | Identidad verificada obligatoria y 18 años o más según el proveedor y la fecha de nacimiento (CIT-03, D-72).                                                                                                                                                                                                            | Bajo            |
| Acoso o violencia en una cita                                             | Media                    | Muy alto | Denuncia con separación inmediata, bloqueo global, avisos ante mensajes ofensivos, fotos ocultas hasta tocarlas, seguridad en la cita y botón de emergencia (CIT-21 a CIT-24).                                                                                                                                          | Medio           |
| Que lo vean personas conocidas (familia, trabajo)                         | Media                    | Alto     | Perfil de Citas separado de Social y Trabajo, ocultarse de contactos y de personas concretas, pausa e incógnito, gratis (CIT-28, CIT-36, D-86).                                                                                                                                                                         | Bajo            |
| Lectura de los chats por LUMEN o por un atacante del servidor             | Media                    | Muy alto | Cifrado de extremo a extremo con vodozemac (D-125). El servidor no ve ni el texto ni el modo, y el filtro de ofensas va en el móvil (SEC-18, D-82).                                                                                                                                                                     | Bajo            |
| Uso de los datos sensibles en otros pilares o para publicidad             | Baja                     | Muy alto | Base separada, pilares aislados (regla 6), sin publicidad personalizada sin consentimiento (NUC-24), sin match un perfil no dice qué cuenta de LUMEN es (D-229), y los datos se descifran solo dentro de Citas.                                                                                                         | Bajo            |
| Metadatos en fotos y audios (ubicación, aparato)                          | Alta                     | Alto     | El servidor recodifica sin metadatos, y se prueba con ubicación y autor en el original (SEC-31).                                                                                                                                                                                                                        | Bajo            |
| Decisiones automatizadas que excluyen a alguien                           | Baja                     | Medio    | Descubrir solo aplica las preferencias que elige cada persona y el orden por likes y plan. No hay puntuación de atractivo ni perfilado oculto (D-76, D-88).                                                                                                                                                             | Bajo            |

## 5. Pendiente antes de abrir al público

1. Firma del delegado de protección de datos y registro del tratamiento.
2. Revisar que «Descargar mis datos» lleva todos los datos de Citas.
3. Proveedor real de verificación de identidad, con contrato de encargado, y evaluación de transferencias si está fuera del EEE.
4. Rotación de la clave maestra de Citas con un HSM o un KMS (SEC-16). Ahora llega por variable de entorno desde el gestor de secretos.
5. Revisión humana de la cola de denuncias (TRV-22).

## 6. Conclusión

Con las medidas aplicadas, el riesgo residual es bajo en todo salvo la seguridad física en las citas, que queda en medio porque depende de lo que pase fuera de la app. No hace falta consulta previa a la AEPD (art. 36) si el delegado confirma esta valoración.
