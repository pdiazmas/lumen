# LUMEN alojado, sin el Mac

La versión de prueba completa (los seis pilares) corre en internet, dentro de la UE (NFR-10). El Mac no
hace falta para usar la app. Hay dos formas, con la misma imagen y el mismo entorno `preview` (D-147):

- **Gratis (ahora):** el servidor en Render y PostgreSQL y los archivos en Neon, los dos en Fráncfort.
- **Máquina propia (más adelante):** todo en una sola máquina con `infra/online`.

Pau, 23-12-2026: «escoge por ahora variantes gratuitas y ya migraremos servicios a unos de pago más
adelante».

**Sigue siendo una versión de prueba:** verificación de identidad, banco y compras son simulados, y
solo debe haber datos de prueba (SEC-38). Para abrirla al público, `docs/LANZAMIENTO.md`.

## La app en el navegador

El mismo servidor sirve la app en la raíz: <https://lumen-p8rz.onrender.com>. La imagen la compila con
`export:web` y la deja en `WEB_DIR`; se actualiza con cada despliegue. Al estar en el mismo sitio que la
API no hace falta CORS. Es una versión de prueba y pide a los buscadores que no la enseñen, pero quien
tenga la dirección puede abrirla y crear una cuenta, igual que desde la app.

En la web se chatea como en el móvil, con el mismo cifrado (D-288). Los avisos con la pestaña
cerrada se activan en Ajustes, Notificaciones (D-294); llamadas, todavía no. La sesión sigue abierta al cerrar el navegador, salvo que al
entrar se diga que no (D-289). El móvil no hace falta, pero sirve de llave: deja entrar a un navegador
leyendo su código y aprueba los dos pasos y los cambios delicados (D-290).

## Gratis: Render y Neon

Ninguno pide tarjeta. Se entra en los dos con GitHub.

1. **Neon:** proyecto en `aws-eu-central-1`. En su editor SQL, crear las bases de
   `infra/postgres/init.sql`, de una en una. En «Settings → Credentials», una credencial con
   `storage:read` y `storage:write`.
2. **Render:** «New → Blueprint» con este repositorio y la rama `beta`; lee `render.yaml`. Hacen
   falta cuatro valores: `DATABASE_SERVER_URL` (la conexión directa de Neon, sin `-pooler`),
   `S3_ENDPOINT`, `S3_ACCESS_KEY` y `S3_SECRET_KEY`. Los de Brevo y Twilio pueden quedar vacíos (más
   abajo). Las demás claves las genera Render.
3. Cada cambio en `beta` con el CI en verde se despliega solo.

`DATABASE_SERVER_URL` da a cada módulo su base (`lumen_social`, `lumen_ledger`…). El cubo de archivos lo
crea el servidor al arrancar. La clave del buzón es `DEV_OUTBOX_KEY`, en «Environment» del panel de Render.

Límites del plan gratuito (diciembre de 2026):

- El servidor se duerme tras 15 minutos sin uso y tarda alrededor de un minuto en despertar.
- Sin llamadas de voz ni vídeo: harían falta puertos UDP. El resto del chat funciona.
- 1 GB entre todas las bases (`DATABASE_LIMIT_MB`: al 80 % falla la tarea «espacio de las bases» del panel), 5 GB de archivos y 5 GB de descarga al mes en Neon; 750 horas al mes en Render.
- Las copias van aparte: el repositorio privado `lumen-copias` hace una cada tres días, la restaura para comprobarla y la guarda 14 días. No lleva las fotos ni los vídeos.
- 512 MB de memoria: los vídeos se recodifican de uno en uno y a 720 de ancho (`VIDEO_MAX_WIDTH`).
- Si se cae, avisa GitHub por correo: `.github/workflows/vigilar.yml` mira cada seis horas `/v1/health/ready`. No más a menudo, porque cada visita lo despierta y gasta las 100 horas de cálculo que da Neon al mes. GitHub apaga las tareas programadas tras 60 días sin cambios en el repositorio.
- El dinero se comprueba al arrancar y cada hora (tarea «conciliación»). Si no cuadra, o si otra tarea de fondo falla tres veces seguidas, llega un correo a `ALERT_EMAIL`, o al remitente (`EMAIL_FROM`) si no se ha puesto. Uno por avería.

### La primera persona del panel

El plan gratuito de Render no tiene consola: la primera invitación se hace desde un ordenador, con el
**mismo commit desplegado** (aplica sus migraciones) y los dos valores de Render → Environment:

```sh
pnpm install && pnpm turbo run build --filter=@lumen/server
DATABASE_SERVER_URL=… STAFF_MASTER_KEY=… node apps/server/dist/staff-invite.js "Nombre"
```

En la máquina propia: `lumen compose exec server node dist/staff-invite.js "Nombre"`. Solo funciona si no hay
nadie; si se han perdido las llaves, `security/playbooks/averias.md`, «Volver a entrar al panel».

Si con varias personas a la vez alguien recibe «demasiadas peticiones» sin motivo, puede que delante haya
más proxies que uno y todas compartan IP: se ajusta con `TRUST_PROXY_HOPS`. No ponerlo a ojo: con uno de
más, cualquiera puede inventarse su IP y saltarse los límites.

### Pasar a la máquina propia

El orden importa. Sin las claves de antes los datos cifrados no se leen, y restaurar sobre tablas ya
creadas da errores.

1. Suspender el servicio en Render, para que nadie escriba.
2. Volcar cada base: `pg_dump --format=custom --no-owner`.
3. En la máquina nueva, escribir en `/etc/lumen/lumen.env` las `*_MASTER_KEY` de Render **antes** de
   `instalar.sh`, y también las de Brevo y Twilio.
4. Instalar, parar el servidor (`lumen compose stop server`), borrar y volver a crear vacías las bases
   `lumen_*` y restaurar cada una con `pg_restore --no-owner --exit-on-error`.
5. Copiar los archivos de un cubo a otro.
6. Arrancar (`lumen desplegar`), entrar con una cuenta y ver una foto y un chat antes de cambiar la
   dirección de la app.

### Restaurar una copia

En la máquina propia: `lumen restaurar AAAA-MM-DD`. Para el servidor, restaura las doce bases aparte y,
solo si todas coinciden con la huella que se guardó al copiar, cambia los nombres a la vez. Si alguna no
vale, no se toca nada y el servidor vuelve con lo que había. La base de un módulo que ese día no
existía queda vacía, y los pilares en pausa siguen en pausa. Nunca se restaura una base sola: si el
libro de Banco y los pedidos son de días distintos, habrá cobros sin pedido.

Los días que hay los dice `lumen estado`. Si un día tiene más de una copia, la última lleva la fecha sola y
las anteriores, también la hora: `lumen restaurar 2026-12-25_0310`.

#### Después de restaurar

1. Entrar con una cuenta y comprobar que está lo que tiene que estar. Lo de antes sigue en las bases
   `lumen_*_anterior`, que ocupan lo mismo que las buenas.
2. **`lumen repetir-bajas`**: las cuentas borradas después de la copia han reaparecido, y esa gente pidió
   que no estuvieran. Las busca comparando con `lumen_identity_anterior`, así que va antes del paso 4; el
   servidor las borra en la hora siguiente. Si «bajas repetidas» falla en «Estado del servicio», alguna no
   se puede borrar porque ha vuelto con dinero o con pedidos en marcha: el registro dice qué cuentas. Ese
   dinero ya salió de LUMEN antes de la baja, así que se corrige con un asiento de Banco, nunca pagándolo.
3. Revisar lo que también ha vuelto atrás y nadie repite solo: las decisiones de moderación tomadas desde
   entonces (panel, «Moderación», «Resueltos»), las cuentas del equipo dadas de baja («Personal») y las
   sesiones cerradas. Ante la duda, cerrarlas todas (`security/playbooks/incidentes.md`).
4. Con «bajas repetidas» en «Bien», `lumen terminar` borra las bases `lumen_*_anterior`. Hasta entonces no se puede volver a restaurar, para
   que una segunda vuelta atrás no se lleve por delante los datos buenos.

#### En Neon

«Restore» alcanza en el plan gratuito **6 horas** atrás o 1 GB de cambios, lo que llegue antes. Para más atrás
están las copias de `lumen-copias`, cada tres días: su README dice cómo volver a una.

1. **Suspender el servicio en Render**, para que nadie escriba mientras tanto.
2. En Neon, crear una rama con lo que hay ahora: sin ella no se sabrá qué cuentas se borraron después.
3. «Restore» de la rama principal a la hora de antes del fallo. Vuelven las doce bases a la vez.
4. Revisar las pausas antes de abrir: las puestas después de esa hora ya no están. En `lumen_staff`,
   `select * from staff.pauses`.
5. Reanudar en Render y seguir los pasos 1 y 3 de «Después de restaurar».
6. Repetir las bajas, comparando con la rama del paso 2, desde un ordenador con el mismo commit, ya
   compilado. Las dos direcciones, en Neon → «Connect», eligiendo la rama y la base `lumen_identity`:

   ```sh
   BACKUP_DATABASE_URL=… node apps/server/dist/ops/backup.js \
     repetir-bajas 'postgresql://…RAMA…/lumen_identity?sslmode=require'
   ```

   Cuando «bajas repetidas» salga bien, borrar la rama.

Cada base guarda la huella de su clave maestra (`server.master_key`). Si las `*_MASTER_KEY` no son las
de antes, el servidor no arranca y dice cuál: hay que recuperar la clave, no borrar la huella. Borrarla
solo tiene sentido si los datos cifrados de esa base ya se dan por perdidos.

## Máquina propia: qué hace falta

Ubuntu 24.04 o Debian 13, amd64 o arm64, con IPv4 pública y puertos 80, 443, 7881 (TCP) y 7882 (UDP)
abiertos. En marcha y sin gente, los contenedores ocupan unos 320 MB de memoria; construir la imagen
pide más, así que lo mínimo son 4 GB (el instalador añade intercambio) y 40 GB de disco. Sin
dominio propio, el instalador usa `IP.sslip.io`, un nombre gratuito que apunta a la IP que lleva escrita.

## Instalar en la máquina propia (una vez)

Una sola máquina con los mismos contenedores que en local: servidor, PostgreSQL, almacén de archivos,
llamadas y Caddy, que pone el HTTPS. La máquina lee el repositorio con una llave que solo sirve para eso.

```sh
sudo -i
apt-get update && apt-get install -y git
ssh-keygen -t ed25519 -N '' -f ~/.ssh/lumen
cat ~/.ssh/lumen.pub   # GitHub → repositorio → Settings → Deploy keys, sin permiso de escritura
git -c core.sshCommand='ssh -i ~/.ssh/lumen' clone -b beta \
  -c core.sshCommand='ssh -i ~/.ssh/lumen' git@github.com:pdiazmas/lumen.git /opt/lumen
/opt/lumen/infra/online/instalar.sh   # o instalar.sh DOMINIO, si hay uno propio
```

El instalador pone Docker, cortafuegos y actualizaciones de seguridad, genera las claves en
`/etc/lumen/lumen.env` (solo las lee root) y arranca todo. Se puede repetir: no cambia claves.

**Guarda aparte `/etc/lumen/lumen.env`**, en un gestor de contraseñas. Sin esas claves, ni los datos
cifrados ni las copias se pueden recuperar.

### Cambiar una clave

Todo cambio en `lumen.env` necesita `lumen desplegar` para que el servidor lo lea. Además:

- **`POSTGRES_PASSWORD`**: PostgreSQL solo la lee al crearse. Primero en la base y después en el archivo; al
  revés, ni el servidor ni las copias pueden entrar.

  ```sh
  lumen compose exec postgres sh -c 'psql -U "$POSTGRES_USER" -d postgres -c "\password $POSTGRES_USER"'
  ```

- **`BACKUP_KEY`**: las copias hechas con la anterior solo se abren con ella. Guardarla 14 días más.
- **`*_MASTER_KEY`**: no se cambian. `security/playbooks/incidentes.md` dice por qué.

En Neon, cambiar la contraseña del usuario anula la anterior al momento: hay corte hasta que Render arranca
con la nueva `DATABASE_SERVER_URL`.

## Apuntar la app del iPhone

```sh
cd apps/mobile
EXPO_PUBLIC_API_URL=https://DOMINIO npx expo run:ios --device --configuration Release
```

En Release la app lleva el código dentro y no busca el Mac. Con un Apple ID gratuito caduca a los 7 días
y hay que repetirlo; con la cuenta de desarrollador (99 € al año) se instala por TestFlight.

## Códigos por email y por SMS

Sin proveedor, los códigos van al buzón simulado. Al poner las variables de uno, ese canal envía de
verdad y la app ofrece solo los canales que envían (D-149). Se ponen en el panel de Render,
«Environment»; con los datos a medias, el servidor no arranca y dice cuál falta.

| Canal | Proveedor | Variables                                                | Coste (diciembre de 2026)                            |
| ----- | --------- | -------------------------------------------------------- | ---------------------------------------------------- |
| Email | Brevo     | `BREVO_API_KEY`, `EMAIL_FROM` (remitente verificado)     | Gratis, 300 al día                                   |
| SMS   | Twilio    | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` | Desde 1,15 $ al mes el número y 0,0875 $ por mensaje |

- Email va por HTTPS porque Render bloquea los puertos de correo en el plan gratuito. Sin dominio
  propio, Brevo cambia la dirección del remitente por una suya y es más fácil acabar en «no deseado».
- SMS: `TWILIO_FROM` es un número con prefijo. Para que ponga «LUMEN», España exige inscribir el
  nombre en el registro de la CNMC. Solo se envía a `SMS_PREFIXES` (por defecto `+34`), para que nadie
  gaste saldo con números de tarificación cara de otros países.

## Verificar identidades de verdad

Sin proveedor la verificación es simulada y la edición de producción no arranca (D-283). Está hecha la
conexión con [Didit](https://docs.didit.me/getting-started/pricing): el documento y la cara se enseñan
en su página y a LUMEN solo llega si la persona es mayor de edad.

- Coste en diciembre de 2026: 0,33 $ por comprobación completa, con 10 $ al mes de regalo (unas 30
  comprobaciones) si la cuenta se abre con un correo de empresa.
- Pasos: crear la cuenta y un flujo de documento, prueba de vida y parecido con edad mínima de 18,
  poner la conservación de datos en lo mínimo y copiar la clave y el flujo en `DIDIT_API_KEY` y
  `DIDIT_WORKFLOW_ID`, los dos a la vez. Antes, probarlo con su entorno de pruebas, que es gratis.
- Falta antes de abrir al público: firmar su contrato de encargado del tratamiento y nombrarlo en la
  política de privacidad.

## Cobrar con tarjeta en la Tienda

La edición pública no lleva Banco, así que se paga con tarjeta en la página de
[Stripe](https://docs.stripe.com/connect/separate-charges-and-transfers) (D-297). Está hecho y apagado:
sin `STRIPE_SECRET_KEY` los cobros son simulados y la edición de producción no arranca.

- Costes vistos en diciembre de 2026 ([pagos](https://stripe.com/en-pt/pricing?locale=es),
  [Connect](https://stripe.com/en-pt/connect/pricing)): 1,5 % + 0,25 € por pago con tarjeta europea
  normal; 2 € al mes por cada tienda que cobre ese mes, más 0,25 % + 0,10 € por ingreso en su banco. Al
  devolver, Stripe no devuelve su comisión. Los paga LUMEN, como las devoluciones que reclame un banco.
- Pasos, con la empresa ya constituida: abrir la cuenta a su nombre, activar Connect como plataforma,
  poner los ingresos de la plataforma en manual (si no, el dinero de quienes venden se iría a la cuenta
  de LUMEN antes de tiempo) y copiar la clave secreta en `STRIPE_SECRET_KEY`. También hace falta
  `PUBLIC_URL`. La clave real solo vale en producción y la de pruebas solo fuera de ella.
- Falta antes de abrir al público: una compra, una devolución y un ingreso con la clave de pruebas (el
  código se ha probado con respuestas imitadas, no contra Stripe), y decidir quién contesta en su panel
  a los pagos que discuta un banco.

## Avisos con la app cerrada, sin la cuenta de Apple

No hay nada que configurar (D-293). Con el permiso dado en LUMEN, Ajustes, Notificaciones, el propio
iPhone pregunta de vez en cuando si hay algo nuevo (`GET /v1/notice-mailbox`) y enseña el aviso.

- Cuándo pregunta lo decide iOS: a los pocos segundos de dejar la app y después entre minutos y horas.
- Si se quita LUMEN de las apps abiertas, no pregunta hasta que se vuelve a abrir.
- Ajustes, Notificaciones dice cuándo miró por última vez.
- Quien escribe necesita una app que diga qué mensajes merecen un aviso (la del PR 161 o posterior).
- En Android no hay avisos de este tipo: allí van por Google (apartado de más abajo).

## Avisos en el iPhone con la app cerrada, por Apple

Hechos y apagados (D-285); al encenderlos sustituyen a los de arriba y llegan al momento: piden la cuenta de desarrollador de Apple (99 € al año), porque sin ella el
iPhone no da la dirección a la que avisar. Van directos a Apple, sin otra empresa y sin más coste.

1. En developer.apple.com, «Keys», crear una con «Apple Push Notifications service» y bajar el `.p8`.
2. En Render, «Environment»: `APNS_KEY` (el contenido del `.p8`), `APNS_KEY_ID`, `APNS_TEAM_ID` y
   `APNS_TOPIC` (el identificador de la app, `app.lumen.dev`). Las cuatro a la vez.
3. `APNS_SANDBOX=true` solo con una app instalada desde Xcode; con TestFlight, sin ella.
4. Compilar la app con `LUMEN_APPLE_TEAM` (el mismo valor que `APNS_TEAM_ID`): añade el permiso para
   recibirlos y la extensión «Avisos», que dice quién escribe y qué (D-299). Xcode registra en la
   cuenta sus identificadores: el de la app, el mismo con `.avisos` y el grupo `group.` más el de la app.

Sin esa variable la app se firma gratis, como hasta ahora, y no pide nada a Apple.

En el plan gratuito, con el servidor dormido los avisos que no son mensajes esperan a que despierte.

## Avisos en Android con la app cerrada, por Google

Hechos y apagados (D-301). Android solo deja despertar una app cerrada por Firebase Cloud Messaging,
de Google: es gratis y pide un proyecto de Firebase. El aviso es siempre el texto genérico, sin
nombre ni mensaje. Sin probar todavía contra Google ni en un móvil Android de verdad.

1. En console.firebase.google.com, crear un proyecto (sin Google Analytics) y, dentro, una app de
   Android con el identificador de LUMEN (`app.lumen.dev`). Bajar su `google-services.json`.
2. En «Configuración del proyecto», «Cuentas de servicio», «Generar nueva clave privada»: baja un
   JSON. Es un secreto: no va al repositorio.
3. En Render, «Environment»: `FCM_SERVICE_ACCOUNT` con el contenido de ese JSON, tal cual o en base64.
4. Compilar la app de Android con `LUMEN_GOOGLE_SERVICES` apuntando al `google-services.json`. Este
   archivo no es secreto, pero tampoco se sube: va como secreto de archivo de la compilación.

Sin la variable del paso 4 la app no pide dirección a Google ni ofrece activar avisos; sin la del
paso 3 el servidor no admite direcciones de Android.

## Entrar

Mientras un canal no tenga proveedor, el código de acceso está en `https://DOMINIO/v1/dev/outbox`. El navegador pide usuario (cualquiera) y
contraseña: el valor de `DEV_OUTBOX_KEY`. Quien tenga esa clave puede entrar en cualquier cuenta.

## Día a día de la máquina propia

| Orden                                   | Qué hace                                                                 |
| --------------------------------------- | ------------------------------------------------------------------------ |
| (sola, cada 5 minutos)                  | Trae los cambios de `beta` y los despliega                               |
| (sola, cada noche)                      | Copia cifrada de las bases en `/var/backups/lumen`, 14 días              |
| (sola, cada semana)                     | `lumen comprobar`                                                        |
| `lumen estado`                          | Versión en marcha, averiada, copias, última comprobación y disco         |
| `lumen volver`                          | Pone la versión anterior y no repone la averiada                         |
| `lumen comprobar`                       | Restaura la última copia en bases temporales y la compara                |
| `lumen restaurar AAAA-MM-DD`            | Vuelve a la copia de ese día                                             |
| `lumen repetir-bajas`                   | Tras restaurar, vuelve a borrar las cuentas borradas después de la copia |
| `lumen terminar`                        | Tras restaurar, borra las bases de antes                                 |
| `lumen compose ps`                      | Estado de los contenedores                                               |
| `lumen compose logs -f server`          | Registro del servidor                                                    |
| `systemctl stop lumen-actualizar.timer` | Deja de actualizarse sola                                                |

Si una versión nueva no responde en 5 minutos, vuelve la imagen anterior y espera al siguiente cambio. Si
lo que falla es construirla (la red, por ejemplo), se reintenta en la pasada siguiente.
Las migraciones ya aplicadas no se deshacen.

**Volver a una versión anterior al 26-12-2026 (`68fc46d6`)**: aquella no sabe que un envío de grupo ya
se devolvió, y daría ese dinero por retenido. Con el servidor parado, en `lumen_comida`:

```sql
update comida.orders set refund_cents = refund_cents + delivery_fee_cents,
  refund_id = coalesce(refund_id, fee_refund_id), fee_kept = false,
  fee_refund_key = null, fee_refund_id = null
where fee_refund_id is not null;
```

Antes no puede quedar ninguno con `fee_refund_key` y sin `fee_refund_id`: los cierra el repaso de cada hora.

Primero el servidor y después la app: una app nueva puede mandar campos que el servidor de antes rechaza.
Al instalar una app en un móvil, apunta su commit en `docs/api/repartidas.txt`: el CI avisa si un cambio
del servidor dejaría de entenderse con ella.

## Lo que no cubre la máquina propia

- Las copias están en la misma máquina y no incluyen las fotos ni los vídeos: protegen de un error, no
  de perder la máquina. Para eso, activa la copia del disco completo del proveedor.
- Una sola máquina: si se cae, LUMEN se cae (NFR-02 sigue pendiente).
- Las claves están en un archivo de la máquina, no en un HSM (SEC-16 sigue pendiente).
