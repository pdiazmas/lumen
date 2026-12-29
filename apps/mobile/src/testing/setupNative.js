// Módulos nativos de fotos, audio y voz: en las pruebas no hay móvil, así que se simulan.
// La app se prueba en español y con un almacén seguro en memoria.
jest.mock('expo-localization', () => ({
  getLocales: () => [{ languageTag: 'es-ES', regionCode: 'ES' }],
}));
jest.mock('expo-contacts', () => ({
  ContactField: { PHONES: 'phones' },
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
  Contact: {
    getAllDetails: jest.fn(async () => [
      { phones: [{ number: '600 00 00 02' }, { number: '+34 600 00 00 02' }] },
      { phones: [{ number: 'no es un teléfono' }] },
    ]),
  },
}));
jest.mock('expo-haptics', () => ({
  selectionAsync: jest.fn(async () => undefined),
  impactAsync: jest.fn(async () => undefined),
  notificationAsync: jest.fn(async () => undefined),
  ImpactFeedbackStyle: { Light: 'light' },
  NotificationFeedbackType: { Success: 'success' },
}));
jest.mock('expo-secure-store', () => require('./secureStore'));
jest.mock('expo-audio', () => ({
  RecordingPresets: { HIGH_QUALITY: {} },
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: true })),
  setAudioModeAsync: jest.fn(async () => undefined),
  createAudioPlayer: () => ({ play: jest.fn(), remove: jest.fn() }),
  useAudioPlayer: () => ({ play: jest.fn(), pause: jest.fn(), replace: jest.fn() }),
  useAudioPlayerStatus: () => ({ playing: false, currentTime: 0, duration: 0 }),
  useAudioRecorder: () => ({
    prepareToRecordAsync: jest.fn(async () => undefined),
    record: jest.fn(),
    stop: jest.fn(async () => undefined),
    uri: 'file:///cache/voz.m4a',
  }),
  useAudioRecorderState: () => ({ isRecording: true, durationMillis: 4000 }),
}));
jest.mock('expo-speech-recognition', () => ({
  ExpoSpeechRecognitionModule: { supportsOnDeviceRecognition: () => false },
}));
jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: true, assets: null })),
  launchCameraAsync: jest.fn(async () => ({ canceled: true, assets: null })),
  requestCameraPermissionsAsync: jest.fn(async () => ({ granted: false })),
}));
jest.mock('expo-location', () => ({
  Accuracy: { Low: 2, High: 4 },
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: true })),
  getForegroundPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
  getLastKnownPositionAsync: jest.fn(async () => null),
  getCurrentPositionAsync: jest.fn(async () => ({
    coords: { latitude: 41.61763, longitude: 0.62001 },
  })),
}));
jest.mock('expo-image-manipulator', () => ({ ImageManipulator: {}, SaveFormat: { JPEG: 'jpeg' } }));
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn(async () => undefined) }));
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }));
// El iPhone que recoge sus avisos: aquí no está, salvo en su prueba.
jest.mock('../../modules/lumen-notices', () => ({ noticeCollector: jest.fn(() => null) }));
jest.mock('expo-notifications', () => ({
  SchedulableTriggerInputTypes: { DATE: 'date', CALENDAR: 'calendar' },
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
  getPermissionsAsync: jest.fn(async () => ({ granted: true })),
  // Sin la cuenta de desarrollador de Apple, el iPhone no da su dirección.
  getDevicePushTokenAsync: jest.fn(async () => Promise.reject(new Error('aps-environment'))),
  AndroidImportance: { DEFAULT: 5, HIGH: 6 },
  setNotificationChannelAsync: jest.fn(async () => null),
  scheduleNotificationAsync: jest.fn(async () => 'id'),
  cancelScheduledNotificationAsync: jest.fn(async () => undefined),
  dismissNotificationAsync: jest.fn(async () => undefined),
  getAllScheduledNotificationsAsync: jest.fn(async () => []),
  cancelAllScheduledNotificationsAsync: jest.fn(async () => undefined),
  getLastNotificationResponse: jest.fn(() => null),
  clearLastNotificationResponse: jest.fn(),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
}));
jest.mock('expo-screen-capture', () => ({
  usePreventScreenCapture: jest.fn(),
  enableAppSwitcherProtectionAsync: jest.fn(async () => undefined),
}));
jest.mock('expo-video', () => ({
  useVideoPlayer: jest.fn(() => ({
    play: jest.fn(),
    pause: jest.fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
  })),
  VideoView: () => null,
}));
// LiveKit (llamadas) necesita WebRTC nativo: las pruebas usan el servidor falso de testing/calls.
jest.mock('@/calls/livekit', () => ({
  liveKitEngine: { connect: jest.fn(), ParticipantVideo: () => null },
}));
// Sin módulo nativo, las claves de operación de los pagos y sus huellas salen de Node.
jest.mock('expo-crypto', () => ({
  ...jest.requireActual('expo-crypto'),
  randomUUID: () => jest.requireActual('node:crypto').randomUUID(),
  digestStringAsync: async (_algorithm, text) =>
    jest.requireActual('node:crypto').createHash('sha256').update(text).digest('hex'),
}));
