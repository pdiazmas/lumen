module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testMatch: ['<rootDir>/src/**/*.test.ts'],
  // Cada prueba crea PGlite con las migraciones: en el CI pasa de 5 s.
  testTimeout: 90_000,
};
