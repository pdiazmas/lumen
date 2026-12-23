# LUMEN alojado, sin el Mac

La versión de prueba completa (los cinco pilares) corre en una máquina propia en internet, dentro de la
UE (NFR-10). El Mac no hace falta para usar la app. Todo es una sola máquina con los mismos contenedores
que en local (D-147): servidor, PostgreSQL, almacén de archivos, llamadas y Caddy, que pone el HTTPS.

**Sigue siendo una versión de prueba:** SMS, verificación de identidad, banco y compras son simulados, y
solo debe haber datos de prueba (SEC-38). Para abrirla al público, `docs/LANZAMIENTO.md`.

## Qué máquina hace falta

Ubuntu 24.04 o Debian 13, amd64 o arm64, con IPv4 pública y puertos 80, 443, 7881 (TCP) y 7882 (UDP)
abiertos. En marcha y sin gente, los contenedores ocupan unos 320 MB de memoria; construir la imagen
pide más, así que lo mínimo son 4 GB (el instalador añade intercambio) y 40 GB de disco. Sin
dominio propio, el instalador usa `IP.sslip.io`, un nombre gratuito que apunta a la IP que lleva escrita.

De momento se usan solo servicios gratuitos (decisión de Pau, 23-12-2026: «escoge por ahora variantes
gratuitas y ya migraremos servicios a unos de pago más adelante»). La máquina es una
`VM.Standard.A1.Flex` de Oracle Cloud Always Free (hasta 2 OCPU y 12 GB, arm64, 200 GB de disco), con
los cuatro puertos abiertos también en la lista de seguridad de su red. Oracle puede retirar las que pasan
7 días casi sin uso. Para migrar, se instala en la máquina nueva con el mismo `lumen.env` y se restauran
las copias y los archivos.

## Instalar (una vez)

El repositorio es privado: la máquina lo lee con una llave que solo sirve para eso.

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

## Entrar

El código de acceso está en `https://DOMINIO/v1/dev/outbox`. El navegador pide usuario (cualquiera) y
contraseña: el valor de `DEV_OUTBOX_KEY`. Quien tenga esa clave puede entrar en cualquier cuenta.

## Día a día

| Orden                                   | Qué hace                                                    |
| --------------------------------------- | ----------------------------------------------------------- |
| (sola, cada 5 minutos)                  | Trae los cambios de `beta` y los despliega                  |
| (sola, cada noche)                      | Copia cifrada de las bases en `/var/backups/lumen`, 14 días |
| `lumen comprobar`                       | Restaura la última copia en bases temporales y la compara   |
| `lumen compose ps`                      | Estado de los contenedores                                  |
| `lumen compose logs -f server`          | Registro del servidor                                       |
| `systemctl stop lumen-actualizar.timer` | Deja de actualizarse sola                                   |

Si una versión nueva no responde en 5 minutos, vuelve la imagen anterior y espera al siguiente cambio.
Las migraciones ya aplicadas no se deshacen.

## Lo que no cubre

- Las copias están en la misma máquina y no incluyen las fotos ni los vídeos: protegen de un error, no
  de perder la máquina. Para eso, activa la copia del disco completo del proveedor.
- Una sola máquina: si se cae, LUMEN se cae (NFR-02 sigue pendiente).
- Las claves están en un archivo de la máquina, no en un HSM (SEC-16 sigue pendiente).
