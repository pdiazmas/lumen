module.exports = {
  preset: 'jest-expo',
  // Los ejecutores del CI son lentos al montar componentes de React Native la primera vez.
  testTimeout: 20_000,
  testMatch: ['<rootDir>/src/**/*.test.ts?(x)'],
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?)|expo(nent)?|@expo(nent)?/.*|react-native-svg)',
  ],
};
