# Modelo de amenazas · LUMEN Plus, compras e invitaciones (fase 5, STRIDE)

Alcance: suscripción a LUMEN Plus (NUC-21), compra de planes de Citas (CIT-30) e invitaciones con
recompensa (TRV-13). Compras simuladas y datos sintéticos.

| Amenaza                | Ejemplo                                                    | Mitigación                                                                                                                            |
| ---------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Manipulación           | Activar un plan de pago sin pagar llamando a la API        | Nada se activa sin que el servidor confirme el recibo con `StoreBilling` y compruebe que es del producto pedido (D-110).              |
| Manipulación           | Usar el recibo de Plus para conseguir Plus Total o Premium | El producto del recibo debe coincidir con el nivel o el plan pedido; si no, «validación fallida».                                     |
| Repudio                | Negar haberse suscrito                                     | La suscripción guarda inicio, fin de prueba, renovación y cancelación; la hoja de pago enseña el importe y la fecha del primer cobro. |
| Elevación              | Repetir el mes gratis                                      | La fecha de fin de prueba se guarda aunque se cancele y no se vuelve a dar.                                                           |
| Suplantación           | Cobrar recompensas con cuentas falsas en serie             | Solo cuenta quien se verifica con documento; como mucho 20 recompensas por persona; el código solo vale los primeros 7 días.          |
| Manipulación           | Cambiar quién te invitó o invitarse a uno mismo            | Una sola invitación por cuenta (clave primaria) y nunca con el código propio.                                                         |
| Divulgación            | Saber quién se ha registrado con un código                 | Solo lo ve quien invitó, con el perfil público de la persona; nada de contacto ni de su verificación más allá de «verificado».        |
| Divulgación            | Leer la agenda para el estado «enviada»                    | No se lee: solo se cuentan las personas que usan el enlace (D-111).                                                                   |
| Denegación de servicio | Inundar las rutas de compra o de invitación                | 10 por hora en suscribirse, cancelar y aceptar invitaciones.                                                                          |
