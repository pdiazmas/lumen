module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  // Cada recorrido levanta el servidor entero sobre PGlite: en el runner del CI puede pasar de 30 s.
  testTimeout: 120_000,
  testMatch: ['<rootDir>/*.journey.test.ts'],
  moduleNameMapper: {
    '^@lumen/server/testing$': '<rootDir>/../../apps/server/src/testing/index.ts',
  },
};
