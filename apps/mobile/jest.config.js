module.exports = {
  preset: 'jest-expo',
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
