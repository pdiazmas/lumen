import { CONSENT_PURPOSES, CrashReportSchema } from '@lumen/contracts';
import { describeCrash, reportCrash, sendPendingCrash, watchCrashes } from '@/analytics/crashes';
import { forgetAnalyticsConsent } from '@/analytics/track';
import { mockServer, signedIn } from '@/testing/router';

const consents = (granted: boolean) => ({
  consents: CONSENT_PURPOSES.map((purpose) => ({
    purpose,
    granted,
    version: '2026-12-29',
    decidedAt: null,
  })),
});
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

function failure() {
  const error = new TypeError('no se puede leer «mi secreto» de marta@example.com');
  error.stack = [
    'TypeError: no se puede leer «mi secreto» de marta@example.com',
    '    at pintar (http://192.168.1.20:8081/index.bundle?platform=ios&token=abc:120:34)',
    '    at anonymous (address at /var/containers/LUMEN.app/main.jsbundle:1:9876)',
    'enviar@/private/var/main.jsbundle:1:55',
  ].join('\n');
  return error;
}

describe('fallos de la app, con el consentimiento de analítica', () => {
  beforeEach(() => {
    signedIn();
    forgetAnalyticsConsent();
  });

  test('dice en qué punto del código, sin el mensaje ni direcciones', () => {
    const report = describeCrash(failure(), 'mensajes/[id]', false);
    expect(CrashReportSchema.parse(report)).toEqual(report);
    expect(report).toMatchObject({ kind: 'TypeError', screen: 'mensajes/[id]', fatal: false });
    expect(report.frames).toEqual([
      'pintar index.bundle:120:34',
      'anonymous main.jsbundle:1:9876',
      'enviar main.jsbundle:1:55',
    ]);
    // Cualquier cosa se puede lanzar, no solo un `Error`.
    expect(CrashReportSchema.safeParse(describeCrash('texto', '?x=1', true)).success).toBe(true);
  });

  test('sin consentimiento no sale del móvil', async () => {
    const calls = mockServer({ '/v1/consents': [consents(false)] });
    reportCrash(failure(), 'mensajes/[id]');
    await settle();
    expect(calls.map((c) => c.path)).toEqual(['/v1/consents']);
  });

  test('un cierre se apunta, deja seguir al sistema y sale una vez al volver a abrir', async () => {
    const system = jest.fn();
    let handler: (error: unknown, fatal?: boolean) => void = system;
    const before = (globalThis as { ErrorUtils?: unknown }).ErrorUtils;
    Object.assign(globalThis, {
      ErrorUtils: {
        getGlobalHandler: () => handler,
        setGlobalHandler: (next: typeof handler) => (handler = next),
      },
    });
    watchCrashes();
    handler(failure(), true);
    await settle();
    Object.assign(globalThis, { ErrorUtils: before });
    expect(system).toHaveBeenCalledTimes(1);

    const calls = mockServer({ '/v1/consents': [consents(true)], '/v1/events/crash': [null] });
    await sendPendingCrash();
    await sendPendingCrash();
    const sent = calls.filter((c) => c.path === '/v1/events/crash');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body).toMatchObject({ kind: 'TypeError', fatal: true });
    expect(JSON.stringify(sent)).not.toContain('secreto');
  });
});
