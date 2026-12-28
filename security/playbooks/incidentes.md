# Respuesta a incidentes (SEC-23)

Este plan sirve para cualquier incidente que afecte a la seguridad o a los datos de las personas:
acceso indebido, fuga, robo de cuentas en masa, caída por ataque o una vulnerabilidad explotada.

## Si estás solo

Hoy no hay guardia, ni CISO, ni DPO: los papeles de este plan los hace quien esté. En este orden:

1. Apuntar la **hora en que lo has sabido**. Desde ella cuentan las 72 horas de la Agencia.
2. **Descargar el registro de Render** («Logs»): solo guarda 7 días y es lo primero que se pierde.
3. Pausar en el panel el pilar afectado. Si no se puede entrar al panel, suspender el servicio en Render.
4. Cambiar lo que se haya filtrado y **cerrar todas las sesiones** (sección 2): cambiar una clave no echa a
   quien ya está dentro.
5. Mirar a quién afecta (sección 3) y notificar, aunque falten datos: se completan después.

## 1. Detectar y declarar (minutos)

- Cualquier persona del equipo que vea algo raro lo declara en el canal de incidentes con hora,
  qué ha visto y dónde. Ante la duda, se declara.
- Quien está de guardia asume la coordinación y abre el registro del incidente: hora a hora, qué se
  sabe y qué se hace.

## 2. Contener (la primera hora)

- Poner en pausa el pilar afectado (TRV-18): panel interno → Activación por fases, con el motivo. Sin desplegar; tarda
  30 segundos como mucho y se quita en el mismo sitio.
- Cuentas afectadas: quien es dueño puede usar el Bloqueo de emergencia (NUC-25), que cierra las
  demás sesiones. Si no puede entrar, soporte cierra todas sus sesiones desde la ficha, con el caso
  abierto; quien tenga su teléfono o una llave suya podrá volver a entrar. Restringir o cerrar la cuenta
  es para quien ha hecho algo mal, no para su víctima.
- Muchas cuentas, o se ha filtrado la base o `DEV_OUTBOX_KEY`: cerrar las sesiones de todo el mundo, también
  las del panel, después de cambiar la clave. Con `--desde` solo se cierran las abiertas desde esa hora.

  ```sh
  # Máquina propia
  lumen compose exec server node dist/ops/sessions.js cerrar-todas
  # Render, desde un ordenador con el mismo commit desplegado, ya compilado
  DATABASE_SERVER_URL=… STAFF_MASTER_KEY=… node apps/server/dist/ops/sessions.js cerrar-todas
  ```

- Rotar los secretos implicados (SEC-16). Un secreto filtrado se rota siempre: se crea el nuevo en
  el proveedor, se cambia en Render → Environment y, cuando el servidor nuevo responde, se anula el
  viejo. Se pueden rotar la clave de Brevo, la de Twilio, las de S3, la contraseña de la base y
  `DEV_OUTBOX_KEY`.
- **Las `*_MASTER_KEY` no se rotan así**: con otra clave no se lee lo ya cifrado y el servidor se
  niega a arrancar. Si se filtra una, poner en pausa y volver a cifrar los datos con un cambio
  preparado y probado antes.
- En la máquina propia, cambiar `POSTGRES_PASSWORD` en `lumen.env` no basta: `docs/ALOJAMIENTO.md`,
  «Cambiar una clave».
- El panel no está publicado. Se abre desde un ordenador contra el servidor online con
  `NEXT_PUBLIC_API_URL=https://DOMINIO pnpm --filter @lumen/admin dev`.
- Guardar pruebas antes de tocar nada: logs, registro del personal, instantánea de la base.

## 3. Valorar y notificar

- Si hay datos personales afectados, avisar al DPO en el momento. Él decide y notifica a la Agencia
  Española de Protección de Datos en un máximo de **72 horas** desde que se supo (RGPD, art. 33).
- Si el riesgo para las personas es alto, avisarlas sin demora con qué ha pasado, qué datos y qué
  pueden hacer (art. 34), por la app y por su contacto.
- La notificación se hace en la sede electrónica de la Agencia (`sedeagpd.gob.es`) y pide, como mínimo (art.
  33.3): qué ha pasado y qué clase de datos, cuántas personas y registros aproximadamente, un contacto,
  qué consecuencias puede tener, y qué se ha hecho y se va a hacer. Si se notifica pasadas las 72 horas,
  también por qué.
- El CISO informa a dirección y decide si hay que avisar a otras autoridades o socios.

### Qué se sabe y dónde

| Pregunta                                          | Dónde                                                                                                                                                  | Cuánto se guarda                 |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- |
| Qué ha hecho alguien del equipo                   | Panel, «Registro de accesos», buscando su nombre                                                                                                       | Siempre; el panel enseña 90 días |
| Quién del equipo ha visto a una persona           | El mismo sitio, buscando el identificador de su cuenta. Incluye las búsquedas y colas en las que salió                                                 | Igual                            |
| De qué personas abrió la ficha alguien del equipo | En la base `lumen_staff`, la consulta de abajo                                                                                                         | 90 días                          |
| Desde qué dispositivos ha entrado una persona     | En la base `lumen_identity`, `identity.sessions`                                                                                                       | `docs/RETENCION.md`              |
| Peticiones con error y arranques                  | Registro de Render, o `lumen compose logs server`                                                                                                      | 7 días en Render                 |
| Qué cuentas leyó un intruso con una sesión robada | **No se sabe.** Las peticiones corrientes no guardan ni cuenta ni IP, a propósito. Se notifica como afectadas a todas a las que esa sesión daba acceso |                                  |

```sql
select g.created_at, g.account_id, g.scope, g.case_ref
from staff.grants g join staff.members m on m.id = g.member_id
where m.name = 'Nombre' and g.status = 'activo' order by g.created_at;
```

## 4. Erradicar y recuperar

- Corregir la causa con el proceso normal de PR (puertas de la sección 2 de AGENTS.md), con
  revisión de AppSec.
- Restaurar desde copias si hace falta (SEC-24) y comprobar que todo funciona antes de reabrir.

## 5. Aprender (en dos semanas)

- Informe posterior sin culpables: cronología, causa, qué funcionó, qué no y acciones con
  responsable y fecha. Se guarda en `security/reviews/`.
- Actualizar el modelo de amenazas afectado y, si falta, añadir una prueba que lo habría detectado.

## Simulacros

Un simulacro cada trimestre con un caso distinto (fuga de un secreto, robo de cuentas, caída). El
primero, antes del lanzamiento.
