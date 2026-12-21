import { compiledPillars } from '@/pillars/registry';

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

/** Título del documento: sin el pilar Banco, el de comisiones no habla de garantía de fondos. */
export const legalTitleKey = (doc: LegalDocument) =>
  doc === 'comisiones' && !compiledPillars().includes('banco')
    ? `legal.doc.${doc}.titleCore`
    : `legal.doc.${doc}.title`;

export const isLegalDocument = (doc: string): doc is LegalDocument =>
  (LEGAL_DOCUMENTS as readonly string[]).includes(doc);

/** Licencias de las piezas de software libre que van dentro de la app. */
export const LICENSES = [
  { name: 'vodozemac', license: 'Apache-2.0' },
  { name: 'dryoc', license: 'MIT' },
  { name: 'libsodium', license: 'ISC' },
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
