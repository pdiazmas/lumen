# Modelo de amenazas · Analítica y enlaces profundos (fase 5)

## Analítica de uso (TRV-12, D-114)

| Amenaza                                           | Medida                                                                                                         |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Seguir a una persona por su uso                   | Solo recuentos por día, evento y pilar; sin cuenta, dispositivo, hora ni IP en la base `lumen_analytics`.      |
| Enviar datos sin permiso                          | El móvil pregunta por el consentimiento antes de enviar y descarta la cola si falta; el servidor lo comprueba. |
| Colar texto libre o datos personales en un evento | `AnalyticsBatchSchema` estricto: nombres y pilares de una lista cerrada, como mucho 50 eventos por envío.      |
| Inflar los recuentos                              | Sesión obligatoria y límite de 120 envíos por hora y cuenta.                                                   |
| Ver el uso desde fuera                            | `GET v1/admin/platform/usage` solo con sesión de personal (llave física).                                      |

## Enlaces profundos (TRV-17, D-113)

| Amenaza                                  | Medida                                                                                        |
| ---------------------------------------- | --------------------------------------------------------------------------------------------- |
| Un enlace lleva directo a pagar          | Planes, Plus y Banco desde un enlace van a Inicio: pagar siempre lo empieza la persona.       |
| Un enlace abre un pilar que no está      | Los enlaces cortos solo llevan a Social si está compilado; si no, a Inicio.                   |
| Datos o secretos en la URL               | Se quitan la consulta y el fragmento; las rutas solo llevan identificadores públicos.         |
| Un dominio falso se hace pasar por LUMEN | Pendiente de asociar el dominio (Universal Links y App Links) con las cuentas de las tiendas. |
