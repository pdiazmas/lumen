module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testMatch: ['<rootDir>/src/**/*.test.ts'],
  // Las pruebas recodifican fotos y vídeos sobre PGlite: en el CI pasan de los 5 s por defecto.
  testTimeout: 90_000,
};
