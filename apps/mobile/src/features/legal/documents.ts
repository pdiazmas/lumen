import { compiledPillars } from '@/pillars/registry';

/**
 * Documentos legales (m-trv-legal, TRV-16). Los textos son borradores de prueba: los definitivos los
 * redacta una asesoría legal antes del lanzamiento (D-108).
 */
export const LEGAL_DOCUMENTS = [
  'terminos',
  'privacidad',
  'borrar-cuenta',
  'cookies',
  'accesibilidad',
  'normas',
  'proteccion-menores',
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
