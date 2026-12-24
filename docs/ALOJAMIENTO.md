# LUMEN alojado, sin el Mac

La versión de prueba completa (los seis pilares) corre en internet, dentro de la UE (NFR-10). El Mac no
hace falta para usar la app. Hay dos formas, con la misma imagen y el mismo entorno `preview` (D-147):

- **Gratis (ahora):** el servidor en Render y PostgreSQL y los archivos en Neon, los dos en Fráncfort.
- **Máquina propia (más adelante):** todo en una sola máquina con `infra/online`.

Pau, 23-12-2026: «escoge por ahora variantes gratuitas y ya migraremos servicios a unos de pago más
adelante».

**Sigue siendo una versión de prueba:** verificación de identidad, banco y compras son simulados, y
solo debe haber datos de prueba (SEC-38). Para abrirla al público, `docs/LANZAMIENTO.md`.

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
- 1 GB de base de datos, 5 GB de archivos y 5 GB de descarga al mes en Neon; 750 horas al mes en Render.
- Sin las copias nocturnas de `infra/online`.
- 512 MB de memoria: los vídeos se recodifican de uno en uno y a 720 de ancho (`VIDEO_MAX_WIDTH`).
- Nadie avisa si se cae. `/v1/health` dice si está en marcha y `/v1/health/ready`, si las bases contestan.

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

Las copias de bases distintas se hacen una detrás de otra, con unos segundos de diferencia. Al volver a
una copia hay que restaurar **todas** las del mismo día, nunca una sola: si el libro de Banco y los
pedidos de Comida o de la Tienda son de días distintos, habrá cobros sin pedido. Los de esos segundos
los cuadran las tareas de cada hora (`settleIntents`, `settleRefunds` y `settle`).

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

## Entrar

Mientras un canal no tenga proveedor, el código de acceso está en `https://DOMINIO/v1/dev/outbox`. El navegador pide usuario (cualquiera) y
contraseña: el valor de `DEV_OUTBOX_KEY`. Quien tenga esa clave puede entrar en cualquier cuenta.

## Día a día de la máquina propia

| Orden                                   | Qué hace                                                    |
| --------------------------------------- | ----------------------------------------------------------- |
| (sola, cada 5 minutos)                  | Trae los cambios de `beta` y los despliega                  |
| (sola, cada noche)                      | Copia cifrada de las bases en `/var/backups/lumen`, 14 días |
| `lumen comprobar`                       | Restaura la última copia en bases temporales y la compara   |
| `lumen compose ps`                      | Estado de los contenedores                                  |
| `lumen compose logs -f server`          | Registro del servidor                                       |
| `systemctl stop lumen-actualizar.timer` | Deja de actualizarse sola                                   |

Si una versión nueva no responde en 5 minutos, vuelve la imagen anterior y espera al siguiente cambio. Si
lo que falla es construirla (la red, por ejemplo), se reintenta en la pasada siguiente.
Las migraciones ya aplicadas no se deshacen.

## Lo que no cubre la máquina propia

- Las copias están en la misma máquina y no incluyen las fotos ni los vídeos: protegen de un error, no
  de perder la máquina. Para eso, activa la copia del disco completo del proveedor.
- Una sola máquina: si se cae, LUMEN se cae (NFR-02 sigue pendiente).
- Las claves están en un archivo de la máquina, no en un HSM (SEC-16 sigue pendiente).
