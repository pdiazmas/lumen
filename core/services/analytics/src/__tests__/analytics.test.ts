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
    expect(await env.analytics.counts(7)).toEqual(
      [
        { day: '2026-12-21', name: 'pilar.abierto', area: 'social', to: null, count: 3 },
        { day: '2026-12-21', name: 'recorrido.cruzado', area: 'citas', to: 'comida', count: 1 },
        { day: '2026-12-21', name: 'citas.match', area: 'citas', to: null, count: 1 },
      ].sort((a, b) => b.count - a.count),
    );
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
