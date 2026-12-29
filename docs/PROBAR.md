# Probar LUMEN en tu iPhone, gratis

Guía para probar la versión de prueba (Social y Tienda) en tu iPhone sin pagar nada: ni cuenta de
desarrollador de Apple, ni tiendas, ni servidores en la nube. El servidor corre en tu Mac y el iPhone
se conecta a él por la wifi de casa. Todos los datos son de prueba.

Para usar la app sin el Mac encendido, el servidor va en una máquina propia en internet:
`docs/ALOJAMIENTO.md`.

Hay dos formas, y puedes usar las dos:

| Forma                        | Qué ves                                                                                     | Qué necesitas                      |
| ---------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------- |
| **A. Expo Go**               | Todas las pantallas de Social y Tienda, perfiles, publicaciones, historias, reels y ajustes | La app gratuita Expo Go            |
| **B. Instalación con Xcode** | Lo anterior y además chat cifrado, llamadas y notas de voz transcritas                      | Mac con Xcode y tu Apple ID normal |

En Expo Go el chat sale con un aviso: el cifrado usa el núcleo nativo `lumen-crypto`, que Expo Go no
lleva (D-29, D-125). Compilar la app necesita Rust (rustup); el resto lo instala el propio script. Para compilar solo el servidor no hace falta Rust: `LUMEN_CRYPTO_WASM=skip pnpm build`. Para probarlo usa la forma B.

## 1. Preparar el Mac (una vez)

1. Instala, todo gratis:
   - [Node 24](https://nodejs.org) y luego, en Terminal, `corepack enable`.
   - [Docker Desktop](https://www.docker.com/products/docker-desktop/) (gratis para uso personal).
   - Xcode desde la App Store (solo para la forma B).
2. Descarga el código y las dependencias:

   ```sh
   git clone https://github.com/pdiazmas/lumen.git
   cd lumen
   git checkout test
   pnpm install
   ```

3. Crea tu `.env` a partir del ejemplo y rellena las claves:

   ```sh
   cp .env.example .env
   ```

   Abre `.env` y pon en cada clave vacía el resultado de `openssl rand -base64 32` (una distinta para
   `IDENTITY_MASTER_KEY`, `CITAS_MASTER_KEY`, `STAFF_MASTER_KEY`, `LIVEKIT_API_SECRET` y `BACKUP_KEY`).

4. Busca la IP de tu Mac en la wifi: menú Apple → Ajustes del Sistema → Wi-Fi → Detalles. Será algo
   como `192.168.1.40`. En esta guía la llamamos `IP_DEL_MAC`.

5. En `.env`, cambia estas líneas para que el iPhone pueda llegar al Mac y solo haya Social y Tienda:

   ```sh
   LUMEN_PILLARS=social,tienda
   LAN_BIND=0.0.0.0
   LIVEKIT_URL=ws://IP_DEL_MAC:7880
   ```

   `LAN_BIND=0.0.0.0` abre el servidor a tu red de casa, no a internet. Quítalo cuando acabes.

## 2. Arrancar el servidor

```sh
docker compose up --build
```

La primera vez tarda unos minutos. Está listo cuando `http://localhost:3000/v1/health` responde en el
navegador del Mac. Desde el iPhone, abre `http://IP_DEL_MAC:3000/v1/health` en Safari para comprobar
que llega.

## 3A. Probar con Expo Go

1. Instala **Expo Go** desde la App Store en el iPhone.
2. En el Mac, en otra ventana de Terminal:

   ```sh
   cd lumen
   LUMEN_PILLARS=social,citas EXPO_PUBLIC_API_URL=http://IP_DEL_MAC:3000 pnpm --filter @lumen/mobile start
   ```

3. Escanea con la cámara del iPhone el código QR que sale en Terminal. Se abre en Expo Go.

## 3B. Instalar con Xcode y tu Apple ID gratuito

1. Abre Xcode → Settings → Accounts y añade tu Apple ID (el de siempre, sin pagar).
2. Conecta el iPhone al Mac con el cable y acepta «Confiar en este ordenador».
3. En el iPhone activa el modo desarrollador: Ajustes → Privacidad y seguridad → Modo desarrollador.
   Se reinicia.
4. En el Mac:

   ```sh
   cd lumen/apps/mobile
   LUMEN_PILLARS=social,citas EXPO_PUBLIC_API_URL=http://IP_DEL_MAC:3000 npx expo run:ios --device
   ```

   Elige tu iPhone en la lista. Si Xcode pide un equipo de firma, abre `apps/mobile/ios/*.xcworkspace`,
   ve a Signing & Capabilities y elige «Personal Team» con tu Apple ID. Si el identificador
   `app.lumen.dev` ya está cogido, cámbialo por otro tuyo, como `app.lumen.pau`.

5. La primera vez, en el iPhone: Ajustes → General → VPN y gestión de dispositivos → tu Apple ID →
   Confiar.

Con un Apple ID gratuito la app caduca a los **7 días**: vuelve a ejecutar el paso 4 para
reinstalarla. Tampoco hay notificaciones push, las llamadas solo suenan con la app abierta (D-45) y las
passkeys no funcionan porque necesitan un dominio asociado (D-21): entra con el código.

## 4. Entrar

1. Crea una cuenta con cualquier teléfono de prueba, como `+34 600 000 001`.
2. No llega ningún SMS: el código está en `http://IP_DEL_MAC:3000/v1/dev/outbox` (ábrelo en Safari).
   Solo existe en desarrollo.
3. La verificación de identidad es simulada y aprueba siempre (para Citas). Puedes hacer una foto de
   cualquier cosa.
4. Para probar matches y chat necesitas dos cuentas: usa el simulador de iOS en el Mac
   (`pnpm --filter @lumen/mobile ios`) o un segundo móvil con otro teléfono de prueba.

## 5. Qué probar

- **Social:** perfil, seguir, publicar fotos, historias, reels con la cámara y el editor, explorar,
  comentarios y guardados.
- **Citas:** perfil con preguntas, descubrir, like a una respuesta, match, primer mensaje, deshacer
  match, pausa e incógnito, «Seguridad en la cita».
- **Mensajes (forma B):** chat cifrado, número de seguridad, grupos, encuestas, ver una vez,
  temporales, notas de voz y llamadas entre las dos cuentas.
- **Ajustes:** temas, idioma (castellano, catalán, inglés), accesibilidad, «Ahorro de datos», centro de
  privacidad, descargar y borrar datos, LUMEN Plus (compra simulada, no cobra nada).
- **Ayuda y seguridad:** abrir un caso de soporte y denunciar un perfil.

Si algo falla, apunta qué hacías y la hora y cuéntamelo en el hilo.

## 6. Medidas que solo se pueden tomar en el iPhone (t038)

Con la forma B, ayúdame a cerrar estos requisitos:

| Requisito              | Cómo medirlo                                                                                                                       |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| NFR-04, arranque < 2 s | Cierra la app del todo, ábrela y cronometra hasta ver la primera pantalla. Tres veces.                                             |
| NFR-17, tamaño         | Ajustes → General → Almacenamiento del iPhone → LUMEN: el tamaño de la app (sin «Documentos y datos»).                             |
| NFR-18, batería        | Usa la app una hora seguida (feed, reels, chat) y mira en Ajustes → Batería cuánto ha gastado LUMEN. El objetivo es menos del 5 %. |

## 7. Problemas frecuentes

- **El iPhone no llega al servidor:** Mac e iPhone en la misma wifi, `LAN_BIND=0.0.0.0` en `.env` y
  `docker compose up` otra vez. Si el Mac tiene el cortafuegos activo, permite Docker.
- **Expo Go dice que la versión no es compatible:** actualiza Expo Go desde la App Store.
- **«No se puede verificar la app»:** repite el paso 5 de la forma B.
- **Tras 7 días no abre:** reinstala con el paso 4 de la forma B.
- **Volver a empezar con datos limpios:** `docker compose down -v` borra la base de datos de prueba.
