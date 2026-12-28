import { ANALYTICS_MIGRATIONS, analyticsSchema, createAnalytics } from '@lumen/analytics';
import type { AnalyticsEvent } from '@lumen/contracts';
import { openDatabase } from '../database';
import { freshDatabase } from '../testing/postgres';

test('dos envíos a la vez con los mismos eventos en otro orden no se bloquean entre sí (DAT-06)', async () => {
  const { db, close } = await openDatabase(
    await freshDatabase('lumen_recuentos'),
    analyticsSchema,
    ANALYTICS_MIGRATIONS,
  );
  const analytics = createAnalytics({ db, clock: { now: () => new Date() } });
  const areas = ['nucleo', 'social', 'banco', 'trabajo', 'citas', 'comida', 'tienda'] as const;
  const events: AnalyticsEvent[] = areas.map((area) => ({ name: 'pilar.abierto', area }));
  const batches = Array.from({ length: 60 }, (_, i) => (i % 2 ? events : [...events].reverse()));
  await Promise.all(batches.map((batch) => analytics.record(batch)));
  expect((await analytics.counts(1)).map(({ count }) => count)).toEqual(areas.map(() => 60));
  await close();
});
