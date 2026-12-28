# Modelo de amenazas · Soporte, ayuda y páginas legales (fase 5, STRIDE)

Alcance: casos de soporte con chat (TRV-08), su cola en el panel, las guías (TRV-15), las páginas
legales y el aviso público de contenido ilegal (TRV-16, CUM-02). Datos sintéticos.

## Casos de soporte

| Amenaza                | Ejemplo                                                      | Mitigación                                                                                                                           |
| ---------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| Suplantación           | Alguien se hace pasar por soporte y pide el código de acceso | El chat de cada caso avisa siempre: soporte nunca pide códigos ni contraseñas y no puede verlos ni cambiarlos. El panel lo recuerda. |
| Divulgación            | Leer el caso de otra persona cambiando el identificador      | El servidor busca el caso por id y cuenta de la sesión; uno ajeno responde «no encontrado», igual que uno que no existe.             |
| Divulgación            | El personal curiosea casos o la ficha de quien escribe       | Abrir un caso en el panel exige el permiso de soporte, crea un acceso temporal de caso (15 min) y queda en el registro encadenado.   |
| Divulgación            | Datos sensibles en el texto (tarjeta, contraseña)            | La app pide no incluirlos. El texto no se escribe nunca en los registros ni en los avisos: el aviso solo dice que hay respuesta.     |
| Denegación de servicio | Llenar la cola con casos repetidos                           | Como mucho 5 casos sin resolver por persona; 10 casos nuevos y 60 mensajes por hora; textos de 2.000 caracteres como máximo.         |
| Repudio                | Negar lo que dijo el equipo                                  | Cada mensaje guarda quién del personal lo escribió (id) y cuándo; la persona ve el nombre de pila.                                   |
| Manipulación           | Inyectar marcado en el chat o en el panel                    | Validación estricta con zod; React y React Native muestran el texto como texto. CSP con nonce en el panel.                           |

## Páginas legales y aviso de contenido ilegal

| Amenaza                | Ejemplo                                       | Mitigación                                                                                                                     |
| ---------------------- | --------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Denegación de servicio | Avisos masivos sin cuenta                     | 10 por hora por origen; cada aviso entra en la cola como caso urgente que decide una persona.                                  |
| Manipulación           | Avisos falsos para retirar contenido legítimo | Nada se retira sin revisión humana (D-97); el aviso exige declarar buena fe.                                                   |
| Divulgación            | Recoger datos de quien avisa sin necesidad    | Nombre y correo opcionales cuando se avisa de abuso sexual infantil; el aviso no pide sesión ni guarda nada en el dispositivo. |
| Suplantación           | Tomar los borradores legales por definitivos  | Cada documento se marca como borrador de prueba hasta que lo revise una asesoría legal (D-108).                                |
