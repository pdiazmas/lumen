module.exports = {
  preset: 'jest-expo',
  // Cada prueba crea móviles con libsignal y sus claves, y la primera carga el cifrado bajo demanda:
  // en el CI puede pasar de 30 s (mismo margen que el servidor).
  testTimeout: 90_000,
  setupFiles: ['<rootDir>/src/testing/setupNative.js'],
  testMatch: ['<rootDir>/src/**/*.test.ts?(x)'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '^@signalapp/libsignal-client-linux$': '<rootDir>/src/testing/libsignalNative.js',
  },
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?)|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|react-native-svg|standard-navigation|@lumen/.*|@signalapp/.*)',
  ],
};
