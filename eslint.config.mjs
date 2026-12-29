// ESLint común de LUMEN. Incluye los límites entre módulos de STACK.md:
// ningún pilar importa de otro pilar; la comunicación va por packages/contracts.
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const PILLARS = ['social', 'banco', 'trabajo', 'citas', 'comida', 'tienda', 'empresas'];

const CRYPTO_PATHS = [
  { name: 'libsodium-wrappers-sumo', message: 'Usa @lumen/crypto.' },
  { name: 'libsodium-wrappers', message: 'Usa @lumen/crypto.' },
  { name: 'vodozemac', message: 'Usa @lumen/crypto/engine.' },
  { name: 'crypto-js', message: 'Prohibido: usa @lumen/crypto.' },
  { name: 'md5', message: 'Prohibido.' },
];

/** Rutas a esos pilares: por su paquete, por el alias de la app o subiendo carpetas. */
const noImportsFrom = (pillars, message) => ({
  'no-restricted-imports': [
    'error',
    {
      paths: CRYPTO_PATHS,
      patterns: [
        {
          regex: `^(@lumen/|@/pillars/|(\\.\\./)+(pillars/)?)(${pillars.join('|')})(/|$)`,
          message,
        },
      ],
    },
  ],
});

const pillarBoundaries = [
  ...PILLARS.map((p) => ({
    files: [`pillars/${p}/**/*.{ts,tsx}`, `apps/mobile/src/pillars/${p}/**/*.{ts,tsx}`],
    rules: noImportsFrom(
      PILLARS.filter((o) => o !== p),
      'Un pilar no importa de otro pilar: usa packages/contracts.',
    ),
  })),
  {
    files: ['core/**/*.ts'],
    rules: noImportsFrom(PILLARS, 'El Núcleo no importa de los pilares.'),
  },
];

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/dist-test/**',
      '**/coverage/**',
      '**/.expo/**',
      '**/web-build/**',
      '**/*.generated.ts',
      'packages/crypto/wasm/**',
      'packages/crypto/rust/target/**',
      'apps/mobile/expo-env.d.ts',
      '**/.turbo/**',
      '**/.next/**',
      'apps/admin/next-env.d.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node, ...globals.jest } },
    rules: {
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-console': ['error', { allow: ['warn', 'error'] }],
      '@typescript-eslint/no-require-imports': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['apps/mobile/**/*.{ts,tsx}', 'apps/admin/**/*.{ts,tsx}', 'packages/ui/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'error' },
  },
  {
    // Solo packages/crypto puede usar librerías criptográficas (regla de código 7).
    files: ['**/*.{ts,tsx}'],
    ignores: ['packages/crypto/**'],
    rules: {
      'no-restricted-imports': ['error', { paths: CRYPTO_PATHS }],
    },
  },
  ...pillarBoundaries,
  {
    // La web de avisos va tal cual al navegador.
    files: ['apps/mobile/public/**/*.js'],
    languageOptions: { globals: { ...globals.browser, ...globals.serviceworker } },
  },
  {
    files: ['**/scripts/**/*.{js,mjs}', '*.mjs', '**/*.config.js', '**/metro.config.js'],
    rules: { 'no-console': 'off' },
  },
);
