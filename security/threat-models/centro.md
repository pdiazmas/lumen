# Modelo de amenazas · Inicio, avisos y búsqueda (fase 5, STRIDE)

Alcance: Inicio unificado, centro de avisos y búsqueda global del Núcleo (TRV-02, TRV-04, TRV-05). Datos sintéticos.

| Amenaza                | Ejemplo                                                        | Mitigación                                                                                                                                              |
| ---------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Divulgación            | El Núcleo acumula datos de Citas o de Social                   | El centro no guarda nada de los pilares: cada pilar calcula sus avisos al pedirlos, y el Núcleo solo guarda cuándo se abrió el centro (D-93).           |
| Divulgación            | Ver avisos de otra cuenta                                      | Las rutas exigen sesión, y cada fuente usa solo la cuenta de la sesión. No hay ningún id en la petición.                                                |
| Divulgación            | Saber quién te ha dado like en Citas sin plan                  | El aviso de Citas no lleva a nadie sin plan, igual que «Te han dado like» (CIT-09).                                                                     |
| Divulgación            | El texto de un comentario o de un mensaje aparece en el centro | Los avisos no llevan textos de los pilares; el móvil compone el título según el tipo. Los chats no pasan por el servidor en claro (SEC-18).             |
| Divulgación            | Datos de Citas visibles fuera de Citas                         | En Inicio y en el centro solo salen el nombre y el número, nunca fotos, mensajes ni preferencias. Apagando Citas en Notificaciones, desaparecen (D-95). |
| Divulgación            | Avisos de un pilar apagado en esta versión                     | Solo cuentan las fuentes de pilares encendidos para quien pide (TRV-18). Se prueba con `LUMEN_PILLARS=social`.                                          |
| Divulgación            | Avisos de personas bloqueadas                                  | Cada pilar filtra bloqueos y visibilidad como en sus propias pantallas (actividad, matches, likes).                                                     |
| Denegación de servicio | Pedir Inicio en bucle, que consulta varios pilares             | 1.200 peticiones por hora y cuenta, además del límite general. Si una fuente falla o tarda, las demás siguen.                                           |
| Divulgación            | Rastrear el directorio con la búsqueda global                  | Usa la búsqueda de personas del Núcleo: por @usuario, 30 por minuto, sin cuentas congeladas ni bloqueos (NUC-19).                                       |
| Suplantación           | Un aviso de sesión falso para engañar                          | Los avisos de seguridad los genera el servidor desde las sesiones reales y llevan a «Sesiones abiertas», donde se pueden cerrar.                        |
