# Averías: qué mirar y qué hacer

Para fugas de datos y accesos indebidos, `incidentes.md`. Esto es para cuando LUMEN no va.

Lo primero, `https://DOMINIO/v1/health/ready` y «Estado del servicio» del panel. `version` es el cambio
desplegado. Con la sesión del panel, «Estado del servicio» dice además qué tareas de fondo fallan, si
salen los correos y los SMS y cuánto ocupa cada base. Quien escriba a soporte por un fallo puede dar
un código de ocho caracteres: es el principio del `req.id` del registro.

| Se ve                                    | Qué pasa                                  | Qué hacer                                                                                                                                  |
| ---------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `health` no contesta                     | El servidor está parado o arrancando      | En Render, si estaba dormido, esperar un minuto. Si no, mirar el registro del último despliegue                                            |
| `health` bien y `health/ready` da 503    | Alguna base no contesta                   | El registro dice cuál («Hay bases que no contestan»). Mirar el estado de Neon. No sirve reiniciar: el servidor se recupera solo            |
| Fallan fotos y adjuntos y lo demás va    | El almacén no contesta                    | Mirar el estado del proveedor. Lo que había que borrar se borra en la siguiente pasada                                                     |
| No arranca: «no es la clave con la que…» | Ha cambiado una `*_MASTER_KEY`            | Volver a poner la de antes. **No** borrar la huella: con otra clave nadie encuentra su cuenta                                              |
| No arranca tras desplegar                | Una migración o una variable que falta    | Render deja en marcha la versión anterior. El registro dice qué variable o qué base                                                        |
| Un pilar falla y los demás no            | Una avería que hace daño mientras se mira | Panel, «Activación por fases», «Poner en pausa» el pilar. Con Banco en pausa no se cobra en ningún sitio. Al arreglarlo, «Reanudar»        |
| Una versión nueva va mal                 | Un fallo nuestro                          | En Render, «Rollback» al despliegue anterior, y deshacer el cambio en `beta`. Las migraciones se quedan: las versiones anteriores las leen |
| Alerta `TareaFallida` o `TareaParada`    | Devoluciones, pagos o borrados sin hacer  | El registro nombra la tarea. Se repite cada hora: si es dinero, no devolver a mano o se devolverá dos veces                                |
| Se han perdido o estropeado datos        | Hay que volver a una copia                | `docs/ALOJAMIENTO.md`, «Restaurar una copia». En Neon, «Restore» de la rama a una hora anterior                                            |
