import { citasAppHarness } from '../testing';
import { areaOf, metricsRegistry } from './metrics';

describe('métricas por pilar (NFR-12)', () => {
  const { start, http, user } = citasAppHarness();

  test('cada petición cuenta en su área, sin rutas con identificadores', async () => {
    expect(areaOf('/v1/social/profiles/laia')).toBe('social');
    expect(areaOf('/v1/citas/discover')).toBe('citas');
    expect(areaOf('/v1/account')).toBe('nucleo');

    await start('social,tienda', { social: true });
    const { auth } = await user('metricas');
    await http().get('/v1/social/feed?mode=para-ti').set(auth).expect(200);
    const text = await metricsRegistry.metrics();
    expect(text).toMatch(
      /lumen_http_request_duration_seconds_count\{area="social",method="GET",status="2xx"\} [1-9]/,
    );
    expect(text).not.toContain('metricas');
  });
});
