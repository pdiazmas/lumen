module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testMatch: ['<rootDir>/src/**/*.test.ts'],
  // Cada prueba arranca una base PGlite: en el runner del CI, a ratos, pasa de los 5 s por defecto.
  testTimeout: 90_000,
};
