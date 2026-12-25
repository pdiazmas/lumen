import {
  CARD_CATEGORIES,
  CARD_CHANNELS,
  CARD_KINDS,
  CARD_STATUSES,
  DISPUTE_REASONS,
  DISPUTE_STATUSES,
  EMPLOYMENT_STATUSES,
  MONEY_REQUEST_STATUSES,
  MOVEMENT_FILTERS,
  MOVEMENT_KINDS,
  SCHEDULE_PERIODS,
  TOPUP_SOURCES,
} from '@lumen/contracts';
import { createI18n, languages } from '@lumen/i18n';

/** Los textos que se eligen con un valor del servidor: sin su clave saldría el código en pantalla. */
const TEXTS: Record<string, readonly string[]> = {
  kind: MOVEMENT_KINDS,
  filters: MOVEMENT_FILTERS,
  requestStatus: MONEY_REQUEST_STATUSES,
  cardKind: CARD_KINDS,
  cardTitle: CARD_KINDS,
  cardStatus: CARD_STATUSES,
  categories: CARD_CATEGORIES,
  channels: CARD_CHANNELS,
  sources: TOPUP_SOURCES,
  topupFrom: TOPUP_SOURCES,
  employmentOptions: EMPLOYMENT_STATUSES,
  'scheduled.every': SCHEDULE_PERIODS,
  'dispute.reason': DISPUTE_REASONS,
  'dispute.status': DISPUTE_STATUSES,
};

test.each(languages)('en %s cada valor del contrato de Banco tiene su texto', (language) => {
  const i18n = createI18n(language);
  const missing = Object.entries(TEXTS)
    .flatMap(([group, values]) => values.map((value) => `banco.${group}.${value}`))
    .filter((key) => !i18n.exists(key));
  expect(missing).toEqual([]);
});
