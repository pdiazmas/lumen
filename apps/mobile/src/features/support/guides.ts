import type { SupportTopic } from '@lumen/contracts';
import type { IconName } from '@lumen/ui';
import { compiledPillars, hasPlans } from '@/pillars/registry';

/** Guías de ayuda: las del Núcleo y las de los pilares que ya existen en la app (D-107). */
export const GUIDES = {
  nucleo: { icon: 'candado', questions: ['code', 'lost', 'blocked', 'delete', 'plus'] },
  social: { icon: 'social', questions: ['private', 'report', 'encryption'] },
  citas: { icon: 'citas', questions: ['verify', 'date', 'hide'] },
  banco: {
    icon: 'banco',
    questions: [
      'topup',
      'request',
      'card',
      'dispute',
      'scam',
      'debit',
      'freeze',
      'limits',
      'held',
      'scheduled',
    ],
  },
  comida: { icon: 'comida', questions: ['late', 'cancel', 'pickup', 'allergens'] },
  tienda: { icon: 'tienda', questions: ['late', 'refund', 'dispute', 'selling', 'claims'] },
  trabajo: { icon: 'trabajo', questions: ['apply', 'salary', 'status'] },
} as const satisfies Partial<Record<SupportTopic, { icon: IconName; questions: string[] }>>;

export type GuideTopic = keyof typeof GUIDES;

export const isGuideTopic = (topic: string): topic is GuideTopic => topic in GUIDES;

/** Guías y temas de un caso que tienen sentido en este binario: el Núcleo y sus pilares. */
export function availableTopics(): SupportTopic[] {
  return ['nucleo', ...compiledPillars()];
}

export function availableGuides(): GuideTopic[] {
  return availableTopics().filter(isGuideTopic);
}

/** Las preguntas de una guía; cancelar un plan, solo si esta edición los vende (D-282). */
export const questionsOf = <T extends GuideTopic>(topic: T) => {
  const questions: readonly (typeof GUIDES)[T]['questions'][number][] = GUIDES[topic].questions;
  return questions.filter((question) => question !== 'plus' || hasPlans());
};
