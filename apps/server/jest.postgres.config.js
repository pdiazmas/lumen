/**
 * Lo que solo se ve con un PostgreSQL de verdad (cortes, bloqueos, varios procesos): PGlite tiene una
 * sola conexión. Necesita `TEST_POSTGRES_URL`, un servidor donde se puedan crear bases.
 */
module.exports = {
  ...require('./jest.config'),
  testMatch: ['<rootDir>/src/**/*.pg.test.ts'],
  testPathIgnorePatterns: ['/node_modules/'],
};
