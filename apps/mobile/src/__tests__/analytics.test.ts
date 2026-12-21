import { CONSENT_PURPOSES } from '@lumen/contracts';
import { flushAnalytics, forgetAnalyticsConsent, track } from '@/analytics/track';
import { mockServer, signedIn } from '@/testing/router';

const consents = (analytics: boolean) => ({
  consents: CONSENT_PURPOSES.map((purpose) => ({
    purpose,
    granted: analytics && purpose === 'analytics',
    version: '2026-12',
    decidedAt: null,
  })),
});

describe('analítica con consentimiento (TRV-12)', () => {
  beforeEach(() => {
    signedIn();
    forgetAnalyticsConsent();
  });

  test('sin consentimiento los eventos no salen del móvil', async () => {
    const calls = mockServer({ '/v1/consents': [consents(false)] });
    track('pilar.abierto', 'citas');
    await flushAnalytics();
    expect(calls.map((c) => c.path)).toEqual(['/v1/consents']);
  });

  test('con consentimiento salen juntos y solo con nombre y pilar', async () => {
    const calls = mockServer({ '/v1/consents': [consents(true)] });
    track('pilar.abierto', 'social');
    track('recorrido.cruzado', 'citas', 'nucleo');
    await flushAnalytics();
    expect(calls.at(-1)).toEqual({
      path: '/v1/events',
      body: {
        events: [
          { name: 'pilar.abierto', area: 'social' },
          { name: 'recorrido.cruzado', area: 'citas', to: 'nucleo' },
        ],
      },
    });
  });
});
