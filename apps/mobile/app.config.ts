import type { ExpoConfig } from 'expo/config';
import { AndroidConfig, withAndroidManifest, type ConfigPlugin } from 'expo/config-plugins';
import edition from '../../packages/contracts/src/edition.json';
import ca from './locales/ca.json';
import en from './locales/en.json';
import { withNoticeExtension } from './plugins/withNoticeExtension.ts';

const CAMERA_TEXT =
  'LUMEN usa la cámara para tus videollamadas, para escanear códigos de seguridad y para hacer fotos y vídeos que publicas o envías en un chat.';
const MICROPHONE_TEXT =
  'LUMEN usa el micrófono para tus llamadas y para grabar notas de voz y vídeos que envías.';

/** Sin afinidad de tarea, otra app no puede colarse en la pila de LUMEN y suplantarla (SEC-05). */
const withoutTaskAffinity: ConfigPlugin = (config) =>
  withAndroidManifest(config, (edited) => {
    AndroidConfig.Manifest.getMainActivityOrThrow(edited.modResults).$['android:taskAffinity'] = '';
    return edited;
  });

/**
 * La agenda y la ubicación solo las usa Citas. Sin ella, Android no las pide; iOS exige un texto por
 * llevar la librería, aunque nunca se llegue a preguntar (CUM-02).
 */
const hasDating = /all|citas/.test(process.env.LUMEN_PILLARS || edition.pillars);
const DATING_PERMISSIONS = [
  'android.permission.READ_CONTACTS',
  'android.permission.ACCESS_COARSE_LOCATION',
  'android.permission.ACCESS_FINE_LOCATION',
];
const withoutDating = ({ ios }: typeof ca, location: string, contacts: string) => ({
  ios: {
    ...ios,
    NSLocationWhenInUseUsageDescription: location,
    NSContactsUsageDescription: contacts,
  },
});

/**
 * Las tiendas guardan para siempre el identificador con el que se publica la app y piden un número
 * mayor en cada subida. Sin ellos es la app de desarrollo, que convive con la publicada.
 */
const APP_ID = process.env.LUMEN_APP_ID ?? 'app.lumen.dev';
const BUILD = Number(process.env.LUMEN_BUILD ?? 1);
if (!Number.isInteger(BUILD) || BUILD < 1) throw new Error('LUMEN_BUILD tiene que ser un entero');

/** El `google-services.json` del proyecto de Firebase. Sin él, Android no recibe avisos de mensajes (D-301). */
const GOOGLE_SERVICES = process.env.LUMEN_GOOGLE_SERVICES;

const config: ExpoConfig = {
  name: 'LUMEN',
  slug: 'lumen',
  scheme: 'lumen',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  userInterfaceStyle: 'automatic',
  backgroundColor: '#000000',
  ios: {
    bundleIdentifier: APP_ID,
    buildNumber: String(BUILD),
    supportsTablet: false,
    config: { usesNonExemptEncryption: true },
    // Los idiomas de la app: sin esto iOS la trata como solo en inglés y VoiceOver lee en inglés
    // los rasgos de los controles («radio button») aunque el teléfono esté en castellano.
    // `audio`: una llamada sigue oyéndose al bloquear el móvil o abrir otra app (MSG-17).
    // `fetch` y su tarea: mirar si hay avisos con la app cerrada (módulo `lumen-notices`, D-293).
    infoPlist: {
      CFBundleDevelopmentRegion: 'es',
      CFBundleLocalizations: ['es', 'ca', 'en'],
      UIBackgroundModes: ['audio', 'fetch'],
      BGTaskSchedulerPermittedIdentifiers: ['app.lumen.avisos'],
    },
  },
  android: {
    package: APP_ID,
    versionCode: BUILD,
    adaptiveIcon: {
      backgroundColor: '#000000',
      foregroundImage: './assets/images/android-icon-foreground.png',
    },
    allowBackup: false,
    ...(GOOGLE_SERVICES && { googleServicesFile: GOOGLE_SERVICES }),
    // Los añaden las librerías y LUMEN no los usa: dibujar sobre otras apps y cambiar la agenda.
    blockedPermissions: [
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.WRITE_CONTACTS',
      ...(hasDating ? [] : DATING_PERMISSIONS),
    ],
  },
  // Los permisos, en el idioma del teléfono.
  locales: hasDating
    ? { ca, en }
    : {
        ca: withoutDating(
          ca,
          'Aquesta versió de LUMEN no fa servir la teva ubicació.',
          'Aquesta versió de LUMEN no fa servir la teva agenda.',
        ),
        en: withoutDating(
          en,
          'This version of LUMEN does not use your location.',
          'This version of LUMEN does not use your address book.',
        ),
      },
  web: { output: 'single', favicon: './assets/images/favicon.png', bundler: 'metro' },
  plugins: [
    // Sin mapa de rutas: enseñaría la lista de pantallas de la app a cualquiera (SEG-12).
    ['expo-router', { sitemap: false }],
    // LUMEN no usa Face ID: sin esto iOS declararía un permiso que nunca pide, y en inglés.
    ['expo-secure-store', { faceIDPermission: false }],
    'expo-localization',
    // Base de datos local de los chats cifrada con SQLCipher (MSG-01, SEC-16).
    ['expo-sqlite', { useSQLCipher: true }],
    [
      'expo-camera',
      {
        cameraPermission: CAMERA_TEXT,
        microphonePermission: MICROPHONE_TEXT,
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission:
          'LUMEN abre tus fotos solo para usar las que elijas: publicarlas o enviarlas en un chat.',
        cameraPermission: CAMERA_TEXT,
        microphonePermission: MICROPHONE_TEXT,
      },
    ],
    ['expo-audio', { microphonePermission: MICROPHONE_TEXT }],
    // Citas solo guarda una ubicación aproximada (unos 1 km) para mostrar distancias (CIT-05).
    [
      'expo-location',
      {
        locationWhenInUsePermission: hasDating
          ? 'LUMEN usa tu ubicación aproximada para mostrar a qué distancia está la gente en Citas, y la exacta solo si envías tu posición a tu contacto de confianza.'
          : 'Esta versión de LUMEN no usa tu ubicación.',
      },
    ],
    [
      'expo-contacts',
      {
        contactsPermission: hasDating
          ? 'LUMEN usa los teléfonos de tu agenda solo para ocultarte de esas personas en Citas. No se guardan.'
          : 'Esta versión de LUMEN no usa tu agenda.',
      },
    ],
    // Transcripción de notas de voz solo en el móvil (MSG-04): el audio no sale del dispositivo.
    [
      'expo-speech-recognition',
      {
        microphonePermission: MICROPHONE_TEXT,
        speechRecognitionPermission:
          'LUMEN transcribe tus notas de voz en el propio móvil. El audio no se envía a nadie.',
      },
    ],
    // Llamadas de voz y vídeo con LiveKit y medios cifrados en el móvil (MSG-17).
    '@livekit/react-native-expo-plugin',
    [
      '@config-plugins/react-native-webrtc',
      { cameraPermission: CAMERA_TEXT, microphonePermission: MICROPHONE_TEXT },
    ],
    [
      'expo-splash-screen',
      { backgroundColor: '#000000', image: './assets/images/splash-icon.png', imageWidth: 96 },
    ],
  ],
  experiments: { typedRoutes: true, reactCompiler: true },
};

/** El equipo de la cuenta de desarrollador de Apple. Sin él, la app se firma gratis y sin sus avisos. */
const team = process.env.LUMEN_APPLE_TEAM;

export default withoutTaskAffinity(team ? withNoticeExtension(config, team) : config);
