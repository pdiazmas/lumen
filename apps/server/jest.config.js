module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  // Cada prueba e2e levanta dos bases PGlite con sus migraciones: en el CI tarda más de 5 s.
  testTimeout: 30_000,
  testMatch: ['<rootDir>/src/**/*.test.ts'],
};
