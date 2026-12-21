/**
 * Documentos legales (m-trv-legal, TRV-16). Los textos son borradores de prueba: los definitivos los
 * redacta una asesoría legal antes del lanzamiento (D-108).
 */
export const LEGAL_DOCUMENTS = [
  'terminos',
  'privacidad',
  'cookies',
  'accesibilidad',
  'normas',
  'comisiones',
] as const;

export type LegalDocument = (typeof LEGAL_DOCUMENTS)[number];

export const isLegalDocument = (doc: string): doc is LegalDocument =>
  (LEGAL_DOCUMENTS as readonly string[]).includes(doc);

/** Licencias de las piezas de software libre que van dentro de la app. */
export const LICENSES = [
  { name: 'libsignal', license: 'AGPL-3.0-only' },
  { name: 'React y React Native', license: 'MIT' },
  { name: 'Expo', license: 'MIT' },
  { name: 'LiveKit', license: 'Apache-2.0' },
  { name: 'Geist y Geist Mono', license: 'OFL-1.1' },
  { name: 'i18next', license: 'MIT' },
  { name: 'Zod', license: 'MIT' },
  { name: 'Zustand', license: 'MIT' },
  { name: 'TanStack Query', license: 'MIT' },
  { name: 'libphonenumber-js', license: 'MIT' },
  { name: 'SimpleWebAuthn', license: 'MIT' },
  { name: 'node-qrcode', license: 'MIT' },
] as const;

/** Código fuente de LUMEN, que la AGPL de libsignal obliga a ofrecer (D-05). */
export const SOURCE_URL = 'https://github.com/pdiazmas/lumen';
