import type { Classification, ContentClassifier, ModerationReason } from '@lumen/contracts';

/** Expresiones de cada motivo, en castellano, catalán e inglés. Sin tildes: se comparan sin ellas. */
const RULES: [ModerationReason, RegExp][] = [
  [
    'fraude',
    /\b(bizum|transferencia por adelantado|paga(r)? (por )?adelantado|tarjeta regalo|western union|cripto(moneda)?s? garantizad[oa]s?|gift card|wire (me )?money|pagament per avancat)\b/,
  ],
  ['spam', /\b(gana dinero rapido|haz clic aqui|click here|sigueme y te sigo|follow for follow)\b/],
  ['acoso', /\b(te voy a (matar|encontrar)|se donde vives|i know where you live|et matare)\b/],
  ['odio', /\b(exterminar a (los|las)|raza inferior|inferior race)\b/],
  ['menor', /\b(tengo 1[0-7] anos|soy menor|i am 1[0-7]|tinc 1[0-7] anys)\b/],
];

const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '');

/**
 * Clasificador falso con reglas simples (STACK: proveedor real cuando se contrate). Señala, nunca
 * decide: cada caso lo resuelve una persona del equipo.
 */
export class RuleClassifier implements ContentClassifier {
  async classifyText(text: string): Promise<Classification> {
    const plain = normalize(text);
    const reasons = RULES.filter(([, rule]) => rule.test(plain)).map(([reason]) => reason);
    return { reasons, score: reasons.length > 0 ? 0.9 : 0 };
  }
}

/** A partir de esta confianza, la revisión automática abre caso o lo marca urgente. */
export const FLAG_THRESHOLD = 0.8;
