/** Solo el tiempo de respuesta de la API (NFR-03), que necesita la CPU para él. */
module.exports = {
  ...require('./jest.config'),
  testMatch: ['<rootDir>/src/performance/**/*.test.ts'],
  testPathIgnorePatterns: ['/node_modules/'],
};
