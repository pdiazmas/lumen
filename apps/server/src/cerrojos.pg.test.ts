import type { DecisionRequest } from '@lumen/contracts';
import { generateKey, initCrypto } from '@lumen/crypto';
import {
  createModeration,
  MODERATION_MIGRATIONS,
  moderationSchema,
  RuleClassifier,
} from '@lumen/moderation';
import { createStaff, deriveStaffKeys, STAFF_MIGRATIONS, staffSchema } from '@lumen/staff';
import { enrollMember, TEST_ORIGIN } from '@lumen/staff/testing';
import { createSupport, SUPPORT_MIGRATIONS, supportSchema } from '@lumen/support';
import { openDatabase } from './database';
import { freshDatabase } from './testing/postgres';

/**
 * Lo que solo protege un cerrojo: PGlite atiende las transacciones de una en una y, con ella, estas
 * reglas se cumplen aunque el cerrojo no esté.
 */
const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ACCOUNT = id(1);
const clock = { now: () => new Date() };
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const closers: (() => Promise<void>)[] = [];

beforeAll(() => initCrypto());
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
});

test('los casos de soporte pedidos a la vez no pasan del tope', async () => {
  const url = await freshDatabase('lumen_cerrojos');
  const { db, close } = await openDatabase(url, supportSchema, SUPPORT_MIGRATIONS);
  closers.push(close);
  const { cases } = createSupport({ db, clock, sender: { send: async () => {} } });
  const question = { topic: 'nucleo' as const, subject: 'No me llega el código', text: 'Ayuda.' };
  await Promise.allSettled(Array.from({ length: 10 }, () => cases.open(ACCOUNT, question)));
  expect(await cases.mine(ACCOUNT)).toHaveLength(5);
});

test('de dos medidas a la vez sobre la misma cuenta queda la más grave', async () => {
  const url = await freshDatabase('lumen_cerrojos');
  const { db, close } = await openDatabase(url, moderationSchema, MODERATION_MIGRATIONS);
  closers.push(close);
  let state = '';
  // Restringir tarda más que cerrar: sin verse, acabaría la cuenta solo restringida.
  const set = (value: string, ms: number) => async () => {
    await pause(ms);
    state = value;
  };
  const { intake, decisions } = createModeration({
    db,
    clock,
    classifier: new RuleClassifier(),
    accounts: {
      restrict: set('restringida', 300),
      close: set('cerrada', 0),
      reinstate: set('', 0),
    },
    accountByUsername: async () => null,
    sender: { channels: ['email'], send: async () => undefined },
    enforcers: {},
  });
  const open = (targetId: string) =>
    intake.report({
      origin: 'social',
      target: 'publicacion',
      targetId,
      accountId: ACCOUNT,
      reporterId: id(2),
      reason: 'spam',
      sourceId: null,
      text: null,
    });
  const [one, two] = [await open(id(3)), await open(id(4))];
  const decide = (caseId: string, action: DecisionRequest['action']) =>
    decisions.decide(caseId, id(5), { action, ground: 'condiciones', statement: 'Publicidad.' });
  await Promise.all([decide(one, 'restringir'), decide(two, 'cerrar')]);
  expect(state).toBe('cerrada');
});

describe('personal', () => {
  async function team() {
    const url = await freshDatabase('lumen_cerrojos');
    const { db, close } = await openDatabase(url, staffSchema, STAFF_MIGRATIONS);
    closers.push(close);
    const staff = createStaff({
      db,
      clock,
      keys: deriveStaffKeys(generateKey()),
      webauthn: { rpId: 'localhost', rpName: 'LUMEN', origins: [TEST_ORIGIN] },
    });
    const rosa = await enrollMember(staff, await staff.keys.bootstrapInvite('Rosa F.'));
    const invite = await staff.keys.invite(rosa.memberId, { name: 'Marc T.', role: 'seguridad' });
    const marc = await enrollMember(staff, invite);
    // Con las conexiones ya abiertas, lo de a la vez va de verdad a la vez.
    await Promise.all(Array.from({ length: 8 }, () => staff.team.list()));
    return { staff, rosa, marc };
  }

  test('dos personas de seguridad que se dan de baja a la vez no dejan el panel sin nadie', async () => {
    const { staff, rosa, marc } = await team();
    const both = await Promise.allSettled([
      staff.team.disable(rosa.memberId, marc.memberId),
      staff.team.disable(marc.memberId, rosa.memberId),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((await staff.team.list()).filter((m) => m.active)).toHaveLength(1);
  });

  test('una petición de contacto repetida a la vez es una, y el registro no se bifurca', async () => {
    const { staff, rosa } = await team();
    const request = {
      accountId: ACCOUNT,
      scope: 'contacto' as const,
      caseRef: 'M-1',
      justification: 'Revisar la denuncia.',
    };
    await Promise.all(
      Array.from({ length: 8 }, () => staff.grants.request(rosa.principal, request, true)),
    );
    expect((await staff.grants.list(rosa.memberId)).pending).toHaveLength(1);
    const record = { memberId: rosa.memberId, action: 'Búsqueda de usuarios' };
    await Promise.all(Array.from({ length: 8 }, () => staff.audit.record(record)));
    expect(await staff.audit.verify()).toBe(true);
  });
});
