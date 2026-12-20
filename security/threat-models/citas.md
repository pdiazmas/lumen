# Modelo de amenazas · Citas (fase 4, STRIDE)

Alcance: perfil de Citas, preguntas con texto, foto o voz, intenciones, preferencias y verificación obligatoria (CIT-01, CIT-02, CIT-03, CIT-34). Datos sintéticos.

| Amenaza                | Ejemplo                                                | Mitigación                                                                                                                                   |
| ---------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Suplantación           | Crear un perfil de Citas con una identidad falsa       | Solo cuentas con identidad verificada y mayores de edad; sin verificación, 403. Si una cuenta la pierde, su perfil deja de verse.            |
| Suplantación           | Menores en Citas                                       | El proveedor confirma la mayoría de edad y la fecha de nacimiento debe dar 18 años o más (D-72).                                             |
| Divulgación            | Ver perfiles o fotos sin estar en Citas                | Perfil, fotos y notas de voz solo los ve quien tiene perfil propio y verificado, sin bloqueo en ningún sentido; si no, 404.                  |
| Divulgación            | Conocer la fecha de nacimiento de otra persona         | Solo se devuelve en el perfil propio; a los demás se les da la edad.                                                                         |
| Divulgación            | Ubicación o aparato en los metadatos de fotos y audios | El servidor recodifica fotos (JPEG) y notas de voz (AAC) sin metadatos; se prueba con ubicación y autor en el original.                      |
| Manipulación           | Poner en el perfil fotos o audios de otra persona      | Solo archivos propios y del tipo de cada sitio, sin repetir; si no, 400 y no se guarda nada.                                                 |
| Manipulación           | Subir un archivo que no es audio o una nota muy larga  | ffprobe comprueba formato y pista de audio; más de 30 s o 5 MB se rechaza antes de guardar.                                                  |
| Denegación de servicio | Subidas que consumen CPU al recodificar                | 120 fotos y 60 notas de voz por hora y cuenta, además del límite general.                                                                    |
| Divulgación            | Restos tras cambiar fotos o borrar el perfil           | Las fotos y audios que el perfil deja de usar se borran al guardar; las subidas sin usar, al día siguiente; todo, al borrar perfil o cuenta. |
| Divulgación            | Token en la dirección de una foto o un audio           | Se piden con la sesión en la cabecera; en web se bajan con fetch y se usan en local (regla 8).                                               |
