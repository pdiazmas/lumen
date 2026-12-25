# Averías: qué mirar y qué hacer

Para fugas de datos y accesos indebidos, `incidentes.md`. Esto es para cuando LUMEN no va.

Lo primero, `https://DOMINIO/v1/health/ready` y «Estado del servicio» del panel. `version` es el cambio
desplegado. Con la sesión del panel, «Estado del servicio» dice además qué tareas de fondo fallan, si
salen los correos y los SMS y cuánto ocupa cada base. Quien escriba a soporte por un fallo puede dar
un código de ocho caracteres: es el principio del `req.id` del registro.

| Se ve                                            | Qué pasa                                                 | Qué hacer                                                                                                                                                                                               |
| ------------------------------------------------ | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `health` no contesta                             | El servidor está parado o arrancando                     | En Render, si estaba dormido, esperar un minuto. Si no, mirar el registro del último despliegue                                                                                                         |
| `health` bien y `health/ready` da 503            | Alguna base no contesta                                  | El registro dice cuál («Hay bases que no contestan»). Mirar el estado de Neon. No sirve reiniciar: el servidor se recupera solo                                                                         |
| Fallan fotos y adjuntos y lo demás va            | El almacén no contesta                                   | Mirar el estado del proveedor. Lo que había que borrar se borra en la siguiente pasada                                                                                                                  |
| No arranca: «no es la clave con la que…»         | Ha cambiado una `*_MASTER_KEY`                           | Volver a poner la de antes. **No** borrar la huella: con otra clave nadie encuentra su cuenta                                                                                                           |
| No arranca tras desplegar                        | Una migración o una variable que falta                   | Render deja en marcha la versión anterior. El registro dice qué variable o qué base                                                                                                                     |
| Un pilar falla y los demás no                    | Una avería que hace daño mientras se mira                | Panel, «Activación por fases», «Poner en pausa» el pilar. Con Banco en pausa no se cobra en ningún sitio. Al arreglarlo, «Reanudar»                                                                     |
| Una versión nueva va mal                         | Un fallo nuestro                                         | «Volver a la versión anterior», más abajo                                                                                                                                                               |
| Fallan las escrituras y el registro dice `53100` | Bases llenas                                             | Mirar los tamaños en Neon: comparten un solo límite. Ampliar el plan antes de borrar nada. El panel no deja entrar, porque entrar también escribe. Avisa antes la tarea «espacio de las bases», al 80 % |
| No arranca: «Falta lumen_X, que ya existía»      | Una base borrada, renombrada o restaurada en otro sitio  | Recuperarla. El servidor no crea otra vacía en su lugar a propósito: parecería que no se ha perdido nada                                                                                                |
| Nadie puede entrar al panel                      | Llave física perdida, y no hay otra persona de Seguridad | «Volver a entrar al panel», más abajo                                                                                                                                                                   |
| Alerta `TareaFallida` o `TareaParada`            | Devoluciones, pagos o borrados sin hacer                 | El registro nombra la tarea. Se repite cada hora: si es dinero, no devolver a mano o se devolverá dos veces                                                                                             |
| Se han perdido o estropeado datos                | Hay que volver a una copia                               | `docs/ALOJAMIENTO.md`, «Restaurar una copia»                                                                                                                                                            |

## Volver a la versión anterior

Las migraciones se quedan: las versiones anteriores las leen. **El panel vuelve a la vez** que el servidor:
con versiones distintas dice que no coinciden y no deja hacer nada.

Volviendo a una versión anterior a `f412b7c` (25-12-2026), además: el registro del personal sale como
manipulado sin estarlo, y se comprueba al reponer la nueva; y las reseñas retiradas vuelven a verse, así que
sus casos se dejan para después.

- **Render.** «Rollback» al despliegue anterior y, después, deshacer el cambio en `beta`. Tiene dos efectos
  que no se ven:
  - Vuelve también a las **variables de entorno de aquel día**. Si desde entonces se ha cambiado una clave,
    por ejemplo porque se filtró, hay que volver a poner la nueva en «Environment».
  - **Apaga el despliegue automático.** Hasta volver a encender «Auto-Deploy» en «Settings», el arreglo de
    `beta` no llega.
  - En el plan gratuito solo guarda las imágenes de los últimos 7 días. Para algo más antiguo, deshacer el
    cambio en `beta` y esperar al despliegue.
- **Máquina propia.** `lumen volver`. La versión mala queda apuntada y no se repone sola; la siguiente que
  llegue a `beta` sí se despliega. `lumen estado` dice cuál está en marcha y cuál es la averiada.

## Volver a entrar al panel

Si hay otra persona de Seguridad, que dé de baja la llave perdida e invite de nuevo. Si no la hay, quien
tiene las claves del servidor puede hacer una invitación de rescate, que da de baja a las personas de
Seguridad que había, cierra sus sesiones y queda en el registro:

```sh
# Máquina propia
lumen compose exec server node dist/staff-invite.js --rescate "Nombre"
# Render, desde un ordenador con el mismo commit desplegado, ya compilado
DATABASE_SERVER_URL=… STAFF_MASTER_KEY=… node apps/server/dist/staff-invite.js --rescate "Nombre"
```

El código que imprime se pega en `/entrar`, y al entrar se registran **dos** llaves: con una sola, la
próxima vez pasará lo mismo. Los dos valores están en Render → Environment; no dejarlos en el historial de
la terminal.
