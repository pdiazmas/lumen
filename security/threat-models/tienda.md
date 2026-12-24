# Modelo de amenazas · Tienda (STRIDE)

Alcance: tiendas de personas verificadas (TIE-07), productos con fotos (TIE-08), compra con la
Cartera (TIE-03), pedidos, devoluciones y opiniones (TIE-04, TIE-05) y comisiones (TIE-10, EMP-06).
El dinero es el de la entidad simulada de Banco (D-151).

| Amenaza                | Ejemplo                                                        | Mitigación                                                                                                                                      |
| ---------------------- | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| Manipulación           | Mandar un precio más bajo desde el móvil                       | El móvil solo dice qué opción y cuántas. El servidor pone los precios y no cobra si su total no coincide con `expectedTotalCents`.              |
| Manipulación           | Cobrar dos veces por un reintento                              | Clave de idempotencia por compra, compartida con la Cartera. Un cobro sin pedido se devuelve solo (`settle`, cada hora).                        |
| Manipulación           | Dos personas compran la última unidad                          | Las existencias se descuentan dentro de la transacción; quien llega tarde recupera su dinero.                                                   |
| Suplantación           | Vender sin dar la cara                                         | Abrir tienda exige identidad verificada. Falta enseñar los datos legales del vendedor profesional (DSA, artículo 30) antes de abrir al público. |
| Fraude                 | Cobrar y no enviar                                             | El dinero no llega a la tienda hasta que acaba el plazo de devolución; sin envío en 7 días se cancela y se devuelve.                            |
| Fraude                 | Marcar como enviado algo que no sale                           | El plazo de devolución corre después de la entrega y quien compra puede pedirla sin motivo. Falta el seguimiento real del transportista.        |
| Fraude                 | Atribuir una venta a un anuncio que nadie abrió                | La comisión extra solo se cobra si esa persona abrió ese anuncio de ese producto; lo comprueba el servidor.                                     |
| Fraude                 | Comprarse a sí mismo para subir en la portada                  | La tienda propia no se puede comprar y solo opina quien ha recibido el producto.                                                                |
| Divulgación            | Ver pedidos o direcciones ajenos                               | Todas las rutas filtran por la sesión; lo ajeno responde «no encontrado». La tienda ve la dirección solo mientras le hace falta.                |
| Divulgación            | Saber quién opina                                              | Las opiniones salen sin nombre ni cuenta.                                                                                                       |
| Divulgación            | Datos de ubicación en las fotos                                | Las fotos se vuelven a codificar al subirlas y pierden sus metadatos.                                                                           |
| Contenido              | Productos falsos o ilegales                                    | Se denuncian (TRV-22), van a la cola de moderación y se retiran de la venta y de los anuncios.                                                  |
| Denegación de servicio | Subidas o compras en masa                                      | Límites por sesión, tamaño máximo de foto, 200 productos por tienda y 30 líneas por compra.                                                     |
| Elevación              | Que la Tienda toque saldos directamente                        | Solo conoce un puerto con cobrar, devolver e ingresar; la Cartera lo implementa.                                                                |
| Pérdida de dinero      | Borrar la cuenta con una compra sin enviar o ventas sin cobrar | La baja se niega antes de borrar nada (`ORDERS_OPEN`) mientras haya dinero por devolverle o por ingresarle (EST-45).                            |
