import { CRASH_RETENTION_DAYS, CRASHES_PER_DAY } from '../analytics';
import { createTestAnalytics } from '../testing';

describe('analítica de producto (TRV-12)', () => {
  test('suma por día, evento y pilar sin guardar quién', async () => {
    const env = await createTestAnalytics();
    await env.analytics.record([
      { name: 'pilar.abierto', area: 'social' },
      { name: 'pilar.abierto', area: 'social' },
      { name: 'recorrido.cruzado', area: 'citas', to: 'comida' },
      { name: 'citas.match', area: 'citas', to: 'social' },
    ]);
    await env.analytics.record([{ name: 'pilar.abierto', area: 'social' }]);
    expect(await env.analytics.counts(7)).toEqual([
      { day: '2026-12-21', name: 'pilar.abierto', area: 'social', to: null, count: 3 },
      { day: '2026-12-21', name: 'citas.match', area: 'citas', to: null, count: 1 },
      { day: '2026-12-21', name: 'recorrido.cruzado', area: 'citas', to: 'comida', count: 1 },
    ]);
    await env.close();
  });

  test('borra los días que pasan de 13 meses (SEC-32)', async () => {
    const env = await createTestAnalytics();
    await env.analytics.record([{ name: 'citas.like', area: 'citas' }]);
    env.advanceDays(400);
    await env.analytics.purgeExpired();
    expect(await env.analytics.counts(401)).toHaveLength(1);
    env.advanceDays(1);
    await env.analytics.purgeExpired();
    expect(await env.analytics.counts(402)).toEqual([]);
    await env.close();
  });
});

describe('fallos de la app', () => {
  const crash = {
    kind: 'TypeError',
    screen: 'mensajes/[id]',
    fatal: false,
    platform: 'ios' as const,
    contract: 1,
    frames: ['pintar main.jsbundle:1:234'],
  };

  test('los iguales de un día se suman, y a los 90 días se borran', async () => {
    const env = await createTestAnalytics();
    await env.analytics.crash(crash);
    await env.analytics.crash(crash);
    await env.analytics.crash({ ...crash, platform: 'android' });
    expect(await env.analytics.crashCounts(7)).toEqual([
      { ...crash, day: '2026-12-21', count: 2 },
      { ...crash, platform: 'android', day: '2026-12-21', count: 1 },
    ]);
    env.advanceDays(CRASH_RETENTION_DAYS + 1);
    await env.analytics.purgeExpired();
    expect(await env.analytics.crashCounts(100)).toEqual([]);
    await env.close();
  });

  test('inventar fallos distintos no llena la base', async () => {
    const env = await createTestAnalytics();
    for (let contract = 1; contract <= CRASHES_PER_DAY + 5; contract += 1)
      await env.analytics.crash({ ...crash, contract });
    expect(await env.analytics.crashCounts(1)).toHaveLength(CRASHES_PER_DAY);
    await env.analytics.crash({ ...crash, contract: 1 });
    expect((await env.analytics.crashCounts(1))[0]).toMatchObject({ contract: 1, count: 2 });
    await env.close();
  });
});
