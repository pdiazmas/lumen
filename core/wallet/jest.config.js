module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  testMatch: ['<rootDir>/src/**/*.test.ts'],
  // Cada prueba crea PGlite con las migraciones: en el CI pasa de 5 s.
  testTimeout: 90_000,
  // Regla de Banco: cobertura mínima del 80 % (NFR-15).
  collectCoverage: true,
  collectCoverageFrom: [
    '<rootDir>/src/**/*.ts',
    '!<rootDir>/src/testing.ts',
    '!<rootDir>/src/__tests__/**',
  ],
  coverageThreshold: { global: { statements: 80, branches: 80, functions: 80, lines: 80 } },
};
