# Modelo de amenazas · Trabajo (fase 7, STRIDE)

Alcance: perfil profesional (TRA-01, TRA-03), búsqueda y ofertas recomendadas (TRA-05, TRA-07),
candidaturas con preguntas de selección (TRA-10 a 12, TRA-15), alertas (TRA-13), publicación con
salario obligatorio (TRA-16, TRA-33), empresas con roles y registro de actividad (TRA-20, TRA-22,
EMP-01, EMP-08) y ofertas fraudulentas (TRA-36). Las empresas de prueba son sintéticas (D-140).
Segunda entrega: contrato digital (TRA-26), turno por horas pagado por la Cartera (TRA-24, TRA-27) y
valoraciones mutuas (TRA-28). El dinero solo se mueve por la API pública de la Cartera, en sandbox.

| Amenaza                | Ejemplo                                                       | Mitigación                                                                                                                                                    |
| ---------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Suplantación           | Un menor o una cuenta sin verificar crea perfil o empresa     | El perfil profesional exige identidad verificada (NUC-06), y sin perfil no hay candidaturas ni empresas.                                                      |
| Suplantación           | Una empresa falsa se hace pasar por verificada                | La insignia solo la pone LUMEN; una empresa creada desde la app nace sin ella y la ficha lo avisa.                                                            |
| Manipulación           | Publicar sin salario, o con la banda al revés                 | El contrato exige salario y convenio, y la base de datos lo repite con restricciones.                                                                         |
| Manipulación           | Oferta que pide dinero, datos bancarios o documentos          | Filtro al publicar (`fraud.ts`), que no dice qué regla saltó; denuncias de una por persona que retiran la oferta al llegar a tres.                            |
| Manipulación           | Inscribirse dos veces o saltarse las preguntas                | Índice único por oferta y persona; el servidor comprueba que cada pregunta tiene respuesta y que las de opciones eligen una.                                  |
| Divulgación            | Ver candidatos o candidaturas ajenas                          | La lista de candidatos y el cambio de estado comprueban el rol en la empresa; las candidaturas se filtran por la sesión.                                      |
| Divulgación            | Cruce con Social o Citas                                      | El perfil profesional es propio del pilar: Trabajo solo pregunta a la identidad si la cuenta está verificada.                                                 |
| Divulgación            | Datos de candidatos en el registro de actividad o en los logs | El registro guarda la acción, quién la hizo y el título de la oferta, nunca el candidato. Los logs no llevan perfiles ni cartas.                              |
| Repudio                | Negar haber publicado o descartado                            | Registro de actividad de la empresa, que solo se añade.                                                                                                       |
| Denegación de servicio | Candidaturas, publicaciones o denuncias en masa               | Límites por hora en inscribirse, publicar y denunciar, además de los generales; topes de alertas, ofertas abiertas y empresas por cuenta.                     |
| Elevación              | Un empleado publica o mueve candidaturas                      | Solo propietario y gestor escriben; cada ruta de empresa comprueba el rol en el servidor.                                                                     |
| Manipulación           | Cambiar el sueldo al enviar el contrato                       | El contrato copia sueldo y convenio de la oferta; la empresa solo pone fecha, horas y condiciones añadidas. Solo se envía a finalistas.                       |
| Manipulación           | Pagar dos veces el mismo turno o un importe distinto          | El importe lo calcula el servidor (horas × precio por hora, céntimos enteros); el pago lleva clave de idempotencia y un contrato pagado no se vuelve a pagar. |
| Suplantación           | Firmar o pagar un contrato ajeno                              | Firma solo la persona contratada; paga solo propietario o gestor de la empresa, desde su propia cuenta de la Cartera y con la hoja de pago.                   |
| Repudio                | Negar haber firmado o pagado                                  | Fecha y hora de cada firma y del pago en el contrato; el pago queda en el libro mayor y en el registro de la empresa.                                         |
| Manipulación           | Valoraciones falsas o repetidas                               | Solo valoran las dos partes de un contrato firmado, una vez cada una.                                                                                         |
| Elevación              | Datos de demostración en producción                           | Las empresas de prueba solo se siembran fuera de producción.                                                                                                  |
| Suplantación           | Publicar empleo como si fuera un restaurante ajeno            | Solo el propietario de la empresa la enlaza, y el servidor comprueba en Comida que el restaurante es de esa misma cuenta; si no, 404.                         |
| Suplantación           | Cuenta de empresa robada con solo un código de acceso         | Crear y gestionar empresas exige passkey (EMP-09); sin ella el servidor responde `PASSKEY_REQUIRED` y la app lleva a crearla.                                 |
| Revelación             | El CV lleva datos de otros modos o de otra persona            | El PDF se monta solo con el perfil de Trabajo de quien lo pide; no hay ruta para el CV de otra cuenta y no se guarda en el servidor.                          |
| Manipulación           | Texto del perfil que rompe el PDF o inyecta objetos           | Todo el texto va como cadena literal con paréntesis y barras en octal; lo que no cabe en WinAnsi se cambia por «?».                                           |
| Revelación             | Leer o borrar cartas de otra persona                          | Las cartas se listan y borran por dueño; borrar una ajena responde 404. La empresa solo ve el texto enviado con la candidatura.                               |

Pendiente: verificación de empresas desde el
panel interno, invitación de miembros y revisión humana de las ofertas retiradas.
