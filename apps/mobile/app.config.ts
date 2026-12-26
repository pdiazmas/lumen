import type { ExpoConfig } from 'expo/config';

// LUMEN_PILLARS decide qué pilares entran en el binario (TRV-18). Se lee aquí y en metro.config.js.
const pillars = process.env.LUMEN_PILLARS ?? '';

const CAMERA_TEXT =
  'LUMEN usa la cámara para tus videollamadas, para escanear códigos de seguridad y para hacer fotos y vídeos que publicas o envías en un chat.';
const MICROPHONE_TEXT =
  'LUMEN usa el micrófono para tus llamadas y para grabar notas de voz y vídeos que envías.';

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
    bundleIdentifier: 'app.lumen.dev',
    supportsTablet: false,
    config: { usesNonExemptEncryption: true },
    // Los idiomas de la app: sin esto iOS la trata como solo en inglés y VoiceOver lee en inglés
    // los rasgos de los controles («radio button») aunque el teléfono esté en castellano.
    // `audio`: una llamada sigue oyéndose al bloquear el móvil o abrir otra app (MSG-17).
    infoPlist: {
      CFBundleDevelopmentRegion: 'es',
      CFBundleLocalizations: ['es', 'ca', 'en'],
      UIBackgroundModes: ['audio'],
    },
  },
  android: {
    package: 'app.lumen.dev',
    adaptiveIcon: {
      backgroundColor: '#000000',
      foregroundImage: './assets/images/android-icon-foreground.png',
    },
    allowBackup: false,
  },
  // Los permisos, en el idioma del teléfono.
  locales: { ca: './locales/ca.json', en: './locales/en.json' },
  web: { output: 'single', favicon: './assets/images/favicon.png', bundler: 'metro' },
  plugins: [
    // Sin mapa de rutas: enseñaría la lista de pantallas de la app a cualquiera (SEG-12).
    ['expo-router', { sitemap: false }],
    'expo-secure-store',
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
        locationWhenInUsePermission:
          'LUMEN usa tu ubicación aproximada para mostrar a qué distancia está la gente en Citas, y la exacta solo si envías tu posición a tu contacto de confianza.',
      },
    ],
    [
      'expo-contacts',
      {
        contactsPermission:
          'LUMEN usa los teléfonos de tu agenda solo para ocultarte de esas personas en Citas. No se guardan.',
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
  extra: { pillars },
};

export default config;
