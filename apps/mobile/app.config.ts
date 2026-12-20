import type { ExpoConfig } from 'expo/config';

// LUMEN_PILLARS decide qué pilares entran en el binario (TRV-18). Se lee aquí y en metro.config.js.
const pillars = process.env.LUMEN_PILLARS ?? '';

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
  },
  android: {
    package: 'app.lumen.dev',
    adaptiveIcon: {
      backgroundColor: '#000000',
      foregroundImage: './assets/images/android-icon-foreground.png',
    },
    allowBackup: false,
  },
  web: { output: 'single', favicon: './assets/images/favicon.png', bundler: 'metro' },
  plugins: [
    'expo-router',
    'expo-secure-store',
    'expo-localization',
    // Base de datos local de los chats cifrada con SQLCipher (MSG-01, SEC-16).
    ['expo-sqlite', { useSQLCipher: true }],
    [
      'expo-camera',
      {
        cameraPermission:
          'LUMEN usa la cámara para escanear el código de seguridad de un contacto.',
        microphonePermission: false,
        recordAudioAndroid: false,
      },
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
