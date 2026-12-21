module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  // Cada prueba e2e levanta dos bases PGlite con sus migraciones y la primera también compila
  // TypeScript: en el runner del CI puede pasar de 30 s.
  testTimeout: 90_000,
  testMatch: ['<rootDir>/src/**/*.test.ts'],
};
