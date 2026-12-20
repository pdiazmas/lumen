import { CONSENT_VERSIONS } from '@lumen/contracts';
import { identitySchema } from '../index';
import { setupIdentity, signUp } from '../testing';

type Env = Awaited<ReturnType<typeof setupIdentity>>;
let env: Env;
let accountId: string;
beforeEach(async () => {
  env = await setupIdentity();
  accountId = (await signUp(env)).account.id;
});
afterEach(() => env.close());

describe('modos y privacidad por modo (NUC-09, NUC-10)', () => {
  test('por defecto solo Social está activo y nadie ve tu ubicación', async () => {
    const modes = await env.identity.modes.list(accountId);
    expect(modes.map((m) => [m.mode, m.enabled, m.location])).toEqual([
      ['social', true, 'nobody'],
      ['dating', false, 'nobody'],
      ['work', false, 'nobody'],
    ]);
  });

  test('cada modo guarda sus ajustes por separado', async () => {
    await env.identity.modes.update(accountId, 'work', { enabled: true, visibility: 'private' });
    const modes = await env.identity.modes.list(accountId);
    expect(modes.find((m) => m.mode === 'work')).toMatchObject({
      enabled: true,
      visibility: 'private',
    });
    expect(modes.find((m) => m.mode === 'social')).toMatchObject({ visibility: 'public' });
  });

  test('en Citas no se puede hacer el perfil público ni abrir los mensajes a todos', async () => {
    await expect(
      env.identity.modes.update(accountId, 'dating', {
        visibility: 'public',
        messages: 'everyone',
      }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      fields: [{ path: 'visibility' }, { path: 'messages' }],
    });
  });
});

describe('consentimientos versionados (NUC-23, NUC-24)', () => {
  test('lo opcional empieza desactivado y sin decidir', async () => {
    const consents = await env.identity.consents.current(accountId);
    expect(consents.every((c) => !c.granted && c.decidedAt === null)).toBe(true);
  });

  test('un cruce se concede y se retira, y queda el historial con versión y fecha', async () => {
    const cross = { purpose: 'cross_contacts_dating' as const };
    await env.identity.consents.decide(accountId, { decisions: [{ ...cross, granted: true }] });
    expect(await env.identity.consents.isGranted(accountId, cross.purpose)).toBe(true);
    await env.identity.consents.decide(accountId, { decisions: [{ ...cross, granted: false }] });
    expect(await env.identity.consents.isGranted(accountId, cross.purpose)).toBe(false);
    const history = await env.identity.consents.history(accountId);
    expect(history.map((h) => [h.purpose, h.granted, h.version])).toEqual([
      [cross.purpose, true, CONSENT_VERSIONS[cross.purpose]],
      [cross.purpose, false, CONSENT_VERSIONS[cross.purpose]],
    ]);
  });

  test('repetir la misma respuesta no añade filas', async () => {
    const decisions = [{ purpose: 'analytics' as const, granted: false }];
    await env.identity.consents.decide(accountId, { decisions });
    await env.identity.consents.decide(accountId, { decisions });
    expect(await env.identity.consents.history(accountId)).toHaveLength(1);
  });

  test('una aceptación de una versión anterior ya no cuenta', async () => {
    await env.identity.ctx.db.insert(identitySchema.consents).values({
      accountId,
      purpose: 'ads',
      granted: true,
      version: '2025-01',
      decidedAt: env.clock.now(),
    });
    expect(await env.identity.consents.isGranted(accountId, 'ads')).toBe(false);
  });
});
