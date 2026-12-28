import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { APPEAL_WINDOW_DAYS, type DecisionRequest } from '@lumen/contracts';
import { MODERATION_MIGRATIONS, moderationSchema, type ReportInput } from '../index';
import { closeTestModeration, createTestModeration, FakeEnforcer } from '../testing';

afterEach(closeTestModeration);

const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [MARTA, ADRIAN, MOD_A, MOD_B] = [id(1), id(3), id(5), id(6)] as const;
const report = (over: Partial<ReportInput> = {}): ReportInput => ({
  origin: 'social',
  target: 'cuenta',
  targetId: ADRIAN,
  accountId: ADRIAN,
  reporterId: MARTA,
  reason: 'spam',
  sourceId: null,
  text: null,
  ...over,
});
const decision = (action: DecisionRequest['action']): DecisionRequest => ({
  action,
  ground: 'condiciones',
  statement: 'La cuenta envía publicidad en masa, algo que prohíben las condiciones.',
});
const revoke = {
  outcome: 'revocada' as const,
  resolution: 'No era publicidad: se devuelve la cuenta.',
};

describe('medidas sobre la cuenta y orden de la cola (TRV-07, CUM-02)', () => {
  it.each([
    ['restringir', 'restringida'],
    ['cerrar', 'cerrada'],
  ] as const)('%s deja la cuenta %s, y revocar la devuelve', async (action, state) => {
    const { moderation, accounts } = await createTestModeration();
    const caseId = await moderation.intake.report(report());
    await moderation.decisions.decide(caseId, MOD_A, decision(action));
    expect(accounts.state.get(ADRIAN)).toBe(state);
    const appeal = await moderation.decisions.appeal(ADRIAN, caseId, { text: 'No envío nada.' });
    expect(await moderation.decisions.openAppeals(MOD_B)).toMatchObject([
      { id: appeal, mine: true },
    ]);
    expect(await moderation.decisions.openAppeals(MOD_A)).toMatchObject([{ mine: false }]);
    await moderation.decisions.resolveAppeal(appeal, MOD_B, revoke);
    expect(accounts.state.has(ADRIAN)).toBe(false);
    expect(await moderation.decisions.openAppeals(MOD_B)).toEqual([]);
    await expect(moderation.decisions.resolveAppeal(appeal, MOD_B, revoke)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('solo un cierre por un caso de estafa retiene el dinero', async () => {
    const { moderation, accounts } = await createTestModeration();
    const spam = await moderation.intake.report(report());
    await moderation.decisions.decide(spam, MOD_A, decision('cerrar'));
    expect(accounts.fraud.has(ADRIAN)).toBe(false);
    const scam = await moderation.intake.report(report({ origin: 'nucleo', reason: 'fraude' }));
    await moderation.decisions.decide(scam, MOD_A, decision('restringir'));
    expect(accounts.fraud.has(ADRIAN)).toBe(false);
    await moderation.decisions.reopen(scam);
    await moderation.decisions.decide(scam, MOD_A, decision('cerrar'));
    expect(accounts.fraud.has(ADRIAN)).toBe(true);
  });

  it('quien aprobó un cierre tampoco resuelve su reclamación (SEG-56)', async () => {
    const { moderation, accounts } = await createTestModeration();
    const caseId = await moderation.intake.report(report());
    await moderation.decisions.hold(caseId, MOD_A, decision('cerrar'));
    expect(accounts.state.get(ADRIAN)).toBe('restringida');
    // Mientras espera a la segunda persona no está en la cola: tiene su lista (VIS-01).
    expect(await moderation.cases.queue()).toMatchObject({ cases: [], total: 0 });
    await moderation.decisions.decide(caseId, MOD_A, decision('cerrar'), { approvedBy: MOD_B });
    expect(accounts.state.get(ADRIAN)).toBe('cerrada');
    const appeal = await moderation.decisions.appeal(ADRIAN, caseId, { text: 'No envío nada.' });
    for (const staffId of [MOD_A, MOD_B])
      await expect(
        moderation.decisions.resolveAppeal(appeal, staffId, revoke),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await moderation.decisions.resolveAppeal(appeal, id(7), revoke);
    expect(accounts.state.has(ADRIAN)).toBe(false);
  });

  it('la restricción de un cierre propuesto se puede reclamar, y ganarla cierra el caso (SEG-56)', async () => {
    const { moderation, accounts } = await createTestModeration();
    const caseId = await moderation.intake.report(report());
    await moderation.decisions.hold(caseId, MOD_A, decision('cerrar'));
    await expect(
      moderation.decisions.decide(caseId, MOD_B, decision('avisar')),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const appeal = await moderation.decisions.appeal(ADRIAN, caseId, { text: 'No envío nada.' });
    await moderation.decisions.resolveAppeal(appeal, MOD_B, revoke);
    expect(accounts.state.has(ADRIAN)).toBe(false);
    expect(await moderation.cases.summary(caseId)).toMatchObject({ status: 'resuelto' });
    // En la transparencia sale la medida; deshacerla ya cuenta como reclamación.
    const figures = await moderation.transparency.report(new Date(0), new Date('2100-01-01'));
    expect(figures).toMatchObject({ appeals: { revocada: 1 } });
    expect(figures.decisionsByAction).toEqual({ restringir: 1 });
  });

  it('acoso y menores van antes que lo anterior en la cola, y el filtro separa por origen', async () => {
    const { moderation, clock } = await createTestModeration();
    const first = await moderation.intake.report(report());
    clock.offsetMs = 60_000;
    const urgent = await moderation.intake.report(report({ targetId: id(9), reason: 'menor' }));
    clock.offsetMs = 120_000;
    const citas = await moderation.intake.report(
      report({ origin: 'citas', targetId: id(10), reason: 'acoso' }),
    );
    expect((await moderation.cases.queue()).cases.map((c) => c.id)).toEqual([urgent, citas, first]);
    expect((await moderation.cases.queue('citas')).cases.map((c) => c.id)).toEqual([citas]);
    const { oldest } = await moderation.cases.stats();
    expect(oldest).not.toBeNull();
    expect(clock.now().getTime() - new Date(oldest!).getTime()).toBeGreaterThanOrEqual(120_000);
  });

  it('una amenaza abre caso por acoso', async () => {
    const { moderation } = await createTestModeration();
    const target = { origin: 'social' as const, target: 'comentario' as const, accountId: ADRIAN };
    await moderation.intake.screen({ ...target, targetId: id(11) }, 'Te voy a encontrar');
    expect((await moderation.cases.queue()).cases[0]).toMatchObject({ reason: 'acoso' });
  });

  it('el informe mide horas y no cuenta lo de fuera del periodo', async () => {
    const { moderation, clock } = await createTestModeration();
    const from = clock.now();
    const caseId = await moderation.intake.report(report());
    clock.offsetMs = 3 * 3_600_000;
    await moderation.decisions.decide(caseId, MOD_A, decision('restringir'));
    const to = new Date(clock.now().getTime() + 1_000);
    clock.offsetMs = 5 * 3_600_000;
    await moderation.intake.report(report({ targetId: id(12), reason: 'odio' }));
    const out = await moderation.transparency.report(from, to);
    expect(out.casesByReason).toEqual({ spam: 1 });
    expect(out.medianHoursToDecision).toBeCloseTo(3, 1);
  });
});

describe('varios casos de la misma cuenta (PER-02, PER-06, PER-11)', () => {
  /** Dos casos abiertos sobre la cuenta de Adrián: uno de la cuenta y otro de una publicación. */
  async function twoCases() {
    const env = await createTestModeration();
    const { intake } = env.moderation;
    const a = await intake.report(report());
    const b = await intake.report(report({ target: 'publicacion', targetId: id(20) }));
    return { ...env, a, b };
  }

  it('proponer otra vez el cierre de una cuenta ya cerrada no la vuelve a abrir (SEG-56)', async () => {
    const { moderation, accounts, a } = await twoCases();
    await moderation.decisions.decide(a, MOD_A, decision('cerrar'));
    await moderation.decisions.reopen(a);
    await moderation.decisions.hold(a, MOD_B, decision('cerrar'));
    expect(accounts.state.get(ADRIAN)).toBe('cerrada');
  });

  it('una oferta que las denuncias ya habían retirado no vuelve al restringir a su cuenta', async () => {
    const trabajo = Object.assign(new FakeEnforcer(), { hidesOnReports: true });
    const { moderation } = await createTestModeration({ enforcers: { trabajo } });
    const job = { origin: 'trabajo' as const, target: 'oferta' as const, targetId: id(20) };
    trabajo.removed.add(id(20));
    const caseId = await moderation.intake.report(report(job));
    await moderation.decisions.decide(caseId, MOD_A, decision('restringir'));
    expect(trabajo.removed.has(id(20))).toBe(true);
    await moderation.decisions.reopen(caseId);
    await moderation.decisions.decide(caseId, MOD_A, decision('avisar'));
    expect(trabajo.removed.has(id(20))).toBe(false);
  });

  it('una medida menor de otro caso no reabre una cuenta cerrada', async () => {
    const { moderation, accounts, a, b } = await twoCases();
    await moderation.decisions.decide(a, MOD_A, decision('cerrar'));
    await moderation.decisions.decide(b, MOD_A, decision('restringir'));
    expect(accounts.state.get(ADRIAN)).toBe('cerrada');
  });

  it('revocar una medida deja la más grave de los demás casos', async () => {
    const { moderation, accounts, a, b } = await twoCases();
    await moderation.decisions.decide(a, MOD_A, decision('restringir'));
    const appeal = await moderation.decisions.appeal(ADRIAN, a, { text: 'No envío nada.' });
    await moderation.decisions.decide(b, MOD_A, decision('cerrar'));
    await moderation.decisions.resolveAppeal(appeal, MOD_B, revoke);
    expect(accounts.state.get(ADRIAN)).toBe('cerrada');
  });

  it('de dos decisiones a la vez vale una, y si la medida falla no queda nada escrito', async () => {
    const { moderation, accounts, a } = await twoCases();
    accounts.close = () => Promise.reject(new Error('identidad caída'));
    await expect(moderation.decisions.decide(a, MOD_A, decision('cerrar'))).rejects.toThrow();
    expect(await moderation.cases.detail(a)).toMatchObject({
      case: { status: 'abierto' },
      decisions: [],
    });
    const both = await Promise.allSettled([
      moderation.decisions.decide(a, MOD_A, decision('restringir')),
      moderation.decisions.decide(a, MOD_B, decision('sin-infraccion')),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((await moderation.cases.detail(a)).decisions).toHaveLength(1);
  });

  it('reabrir un caso decidido por error y archivarlo deshace la medida', async () => {
    const { moderation, accounts, social, b } = await twoCases();
    await moderation.decisions.decide(b, MOD_A, decision('retirar'));
    await moderation.decisions.reopen(b);
    // Vuelve por delante de lo que ya esperaba.
    expect((await moderation.cases.queue()).cases[0]).toMatchObject({ id: b, urgent: true });
    expect(social.removed.has(id(20))).toBe(true);
    await moderation.decisions.decide(b, MOD_A, decision('restringir'));
    expect(social.removed.has(id(20))).toBe(false);
    expect(accounts.state.get(ADRIAN)).toBe('restringida');
    await moderation.decisions.reopen(b);
    await expect(moderation.decisions.reopen(b)).rejects.toMatchObject({ code: 'CONFLICT' });
    await moderation.decisions.decide(b, MOD_A, decision('sin-infraccion'));
    expect(accounts.state.has(ADRIAN)).toBe(false);
  });

  it('reabrir uno del que ya hay otro abierto lleva a ese (CON-03)', async () => {
    const { moderation, a } = await twoCases();
    await moderation.decisions.decide(a, MOD_A, decision('sin-infraccion'));
    const newer = await moderation.intake.report(report({ reporterId: MOD_B }));
    expect(newer).not.toBe(a);
    expect(await moderation.decisions.reopen(a)).toBe(newer);
    expect((await moderation.cases.summary(a)).status).toBe('resuelto');
    await moderation.decisions.decide(newer, MOD_A, decision('sin-infraccion'));
    expect(await moderation.decisions.reopen(a)).toBe(a);
  });

  it('si prospera la reclamación de quien denunció, decide otra persona y vuelve a revisión', async () => {
    const { moderation, a } = await twoCases();
    await moderation.decisions.decide(a, MOD_A, decision('sin-infraccion'));
    // A la persona denunciada no se le cuenta una denuncia que no llevó a nada (USO-23).
    expect((await moderation.mine.get(ADRIAN)).decisions).toEqual([]);
    const appeal = await moderation.decisions.appeal(MARTA, a, { text: 'Sigue enviando spam.' });
    expect((await moderation.cases.stats()).pending).toBe(2);
    await moderation.decisions.resolveAppeal(appeal, MOD_B, revoke);
    expect((await moderation.mine.get(MARTA)).reports.find((r) => r.caseId === a)).toMatchObject({
      decision: null,
      appealResolution: revoke.resolution,
    });
    const notices = await moderation.center.notices!({ accountId: MARTA, sessionId: 's' });
    expect(notices.map((n) => [n.kind, n.ref])).toContainEqual(['seguridad.appeal', a]);
    await expect(
      moderation.decisions.decide(a, MOD_A, decision('sin-infraccion')),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await moderation.decisions.decide(a, MOD_B, decision('restringir'));
  });
});

describe('avisos de menores y borrado (PRI-04, PRI-08, PRI-11)', () => {
  const notice = {
    url: 'https://lumen.example/social/p/1',
    explanation: 'Hay imágenes que no deberían estar publicadas en ningún sitio.',
    childAbuse: false,
    name: 'Rosa Ferrer',
    email: 'rosa@example.com',
    goodFaith: true as const,
  };

  it('un aviso de abuso infantil va primero, aunque llegue después', async () => {
    const { moderation, clock } = await createTestModeration();
    await moderation.intake.notice(notice, null);
    clock.offsetMs = 60_000;
    const first = await moderation.intake.notice({ ...notice, childAbuse: true }, null);
    const { cases, total } = await moderation.cases.queue();
    expect(total).toBe(2);
    expect(cases[0]).toMatchObject({ id: first, reason: 'menor', urgent: true });
  });

  it('borrar la cuenta cierra sus casos y quita lo que dice de quién eran', async () => {
    const { moderation, db } = await createTestModeration();
    const decided = await moderation.intake.report(report());
    await moderation.decisions.decide(decided, MOD_A, decision('restringir'));
    await moderation.decisions.appeal(ADRIAN, decided, { text: 'Soy Adrián y vivo en Vic.' });
    await moderation.intake.report(report({ target: 'publicacion', targetId: id(20) }));
    // Y otra ya contestada: se queda la cifra, no lo que se escribieron.
    const answered = await moderation.intake.report(report({ targetId: id(21) }));
    await moderation.decisions.decide(answered, MOD_A, decision('avisar'));
    const text = 'Soy Adrián y vivo en Vic.';
    const appeal = await moderation.decisions.appeal(ADRIAN, answered, { text });
    const resolution = 'Se mantiene: el perfil de Vic es suyo.';
    await moderation.decisions.resolveAppeal(appeal, MOD_B, { outcome: 'confirmada', resolution });
    await db.insert(moderationSchema.notices).values({
      id: id(30),
      caseId: decided,
      url: 'https://lumen.app/u/adrian',
      explanation: 'Adrián, de Vic, publica esto.',
      createdAt: new Date(),
    });
    await moderation.retention.purgeAccount(ADRIAN);
    await moderation.retention.purgeAccount(MARTA);
    expect((await moderation.cases.queue()).total).toBe(0);
    const tables = moderationSchema;
    const rows = JSON.stringify([
      await db.select().from(tables.cases),
      await db.select().from(tables.notices),
      await db.select().from(tables.appeals),
      await db.select().from(tables.decisions),
      await db.select().from(tables.reports),
    ]);
    for (const trace of [ADRIAN, MARTA, 'Vic', 'adrian', 'publicidad'])
      expect(rows).not.toContain(trace);
  });

  it('las pruebas duran lo que el caso y 30 días, o 185 si hubo una medida (D-273)', async () => {
    const { moderation, clock } = await createTestModeration();
    const [open, cleared, measured] = [id(41), id(42), id(43)];
    const about = async (sourceId: string) =>
      moderation.intake.report(report({ targetId: sourceId, sourceId }));
    await about(open);
    await moderation.decisions.decide(await about(cleared), MOD_A, decision('sin-infraccion'));
    const last = await about(measured);
    await moderation.decisions.decide(last, MOD_A, decision('avisar'));
    const held = async () => [
      ...(await moderation.retention.holding([open, cleared, measured, id(44)])),
    ];
    expect(await held()).toEqual(expect.arrayContaining([open, cleared, measured]));
    // Que la persona borre la cuenta no acorta el plazo.
    await moderation.retention.purgeAccount(ADRIAN);
    clock.offsetMs = 31 * 86_400_000;
    expect(await held()).toEqual([measured]);
    clock.offsetMs = (APPEAL_WINDOW_DAYS + 1) * 86_400_000;
    expect(await held()).toEqual([]);
  });

  it('una reclamación abierta conserva las pruebas aunque pase el plazo', async () => {
    const { moderation, clock } = await createTestModeration();
    const caseId = await moderation.intake.report(report({ sourceId: id(45) }));
    await moderation.decisions.decide(caseId, MOD_A, decision('sin-infraccion'));
    await moderation.decisions.appeal(MARTA, caseId, { text: 'Lo ha vuelto a hacer.' });
    clock.offsetMs = 60 * 86_400_000;
    expect([...(await moderation.retention.holding([id(45)]))]).toEqual([id(45)]);
  });

  it('la migración limpia lo que dejaron las cuentas ya borradas, y nada más (ACT-05)', async () => {
    const { moderation, db } = await createTestModeration();
    const { cases, notices } = moderationSchema;
    const gone = await moderation.intake.report(report());
    await moderation.decisions.decide(gone, MOD_A, decision('restringir'));
    await db.update(cases).set({ accountId: null });
    const url = 'https://lumen.app/u/adrian';
    await db.insert(notices).values({
      id: id(30),
      caseId: gone,
      url,
      explanation: 'Adrián publica esto.',
      createdAt: new Date(),
    });
    const alive = await moderation.intake.report(report({ targetId: MARTA, accountId: MARTA }));
    await moderation.decisions.decide(alive, MOD_A, decision('restringir'));
    const link = await moderation.intake.notice(notice, null);
    await moderation.decisions.decide(link, MOD_A, decision('sin-infraccion'));

    const file = join(MODERATION_MIGRATIONS, '0005_cuentas-borradas.sql');
    for (const statement of readFileSync(file, 'utf8').split('--> statement-breakpoint'))
      await db.execute(statement);
    const left = JSON.stringify([await db.select().from(cases), await db.select().from(notices)]);
    for (const trace of [ADRIAN, url, 'Adrián']) expect(left).not.toContain(trace);
    expect((await moderation.cases.find(alive)).targetId).toBe(MARTA);
    expect((await moderation.cases.detail(link)).notices).toMatchObject([{ url: notice.url }]);
  });

  it('el nombre de quien avisó se borra cuando ya no cabe reclamar', async () => {
    const { moderation, clock, db } = await createTestModeration();
    const caseId = await moderation.intake.notice(notice, null);
    const name = async () => (await db.select().from(moderationSchema.notices))[0]!.name;
    await moderation.decisions.decide(caseId, MOD_A, decision('sin-infraccion'));
    clock.offsetMs = (APPEAL_WINDOW_DAYS - 1) * 86_400_000;
    await moderation.retention.purgeExpired();
    expect(await name()).toBe('Rosa Ferrer');
    clock.offsetMs = (APPEAL_WINDOW_DAYS + 1) * 86_400_000;
    await moderation.retention.purgeExpired();
    expect(await name()).toBeNull();
  });
});

describe('reclamaciones con varias decisiones (ADV-04, ADV-05, PAN-02)', () => {
  /** Adrián y Marta reclaman la misma decisión; Marta denunció. */
  async function twoAppeals() {
    const env = await createTestModeration();
    const { intake, decisions } = env.moderation;
    const caseId = await intake.report(report());
    await decisions.decide(caseId, MOD_A, decision('restringir'));
    const affected = await decisions.appeal(ADRIAN, caseId, { text: 'No envío nada.' });
    const reporter = await decisions.appeal(MARTA, caseId, { text: 'Tendría que cerrarse.' });
    return { ...env, caseId, affected, reporter };
  }

  it('con una reclamación pendiente no se reabre', async () => {
    const { moderation, caseId } = await twoAppeals();
    await expect(moderation.decisions.reopen(caseId)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('quien perdió la reclamación no vuelve a decidir, aunque reabra el caso', async () => {
    const { moderation, caseId, affected, reporter } = await twoAppeals();
    await moderation.decisions.resolveAppeal(affected, MOD_B, revoke);
    await moderation.decisions.resolveAppeal(reporter, MOD_B, { ...revoke, outcome: 'confirmada' });
    await moderation.decisions.reopen(caseId);
    await expect(
      moderation.decisions.decide(caseId, MOD_A, decision('restringir')),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await moderation.decisions.decide(caseId, MOD_B, decision('avisar'));
  });

  it('ni quien propuso ni quien aprobó un cierre revocado lo repiten entre los dos (SEG-56)', async () => {
    const { moderation, accounts } = await createTestModeration();
    const { decisions } = moderation;
    const [MOD_C, MOD_D] = [id(7), id(8)] as const;
    const caseId = await moderation.intake.report(report());
    await decisions.hold(caseId, MOD_A, decision('cerrar'));
    await decisions.decide(caseId, MOD_A, decision('cerrar'), { approvedBy: MOD_B });
    const appeal = await decisions.appeal(ADRIAN, caseId, { text: 'No envío nada.' });
    // De dos respuestas a la vez vale una.
    const both = await Promise.allSettled([
      decisions.resolveAppeal(appeal, MOD_C, revoke),
      decisions.resolveAppeal(appeal, MOD_D, revoke),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    await decisions.reopen(caseId);
    const forbidden = { code: 'FORBIDDEN' };
    for (const staffId of [MOD_A, MOD_B]) {
      await expect(decisions.hold(caseId, staffId, decision('cerrar'))).rejects.toMatchObject(
        forbidden,
      );
      await expect(decisions.decide(caseId, staffId, decision('restringir'))).rejects.toMatchObject(
        forbidden,
      );
    }
    expect(accounts.state.has(ADRIAN)).toBe(false);
    await decisions.hold(caseId, MOD_C, decision('cerrar'));
    await expect(
      decisions.decide(caseId, MOD_C, decision('cerrar'), { approvedBy: MOD_A }),
    ).rejects.toMatchObject(forbidden);
    expect(accounts.state.get(ADRIAN)).toBe('restringida');
  });

  it('un caso con un cierre propuesto no se pierde si prospera lo que reclama quien denunció (VER-02)', async () => {
    const { moderation } = await createTestModeration();
    const { cases, decisions, intake } = moderation;
    const caseId = await intake.report(report());
    await decisions.hold(caseId, MOD_A, decision('cerrar'));
    const appeal = await decisions.appeal(MARTA, caseId, { text: 'Hay más mensajes.' });
    await decisions.resolveAppeal(appeal, MOD_B, revoke);
    const { cases: queued } = await cases.queue();
    // Quien lo restringió lo ve en la cola, pero le toca a otra persona (VER-04).
    expect(await decisions.withMine(MOD_A, queued)).toMatchObject([{ id: caseId, mine: false }]);
    expect(await decisions.withMine(MOD_B, queued)).toMatchObject([{ id: caseId, mine: true }]);
    await decisions.decide(caseId, MOD_B, decision('avisar'));
  });

  it('si prospera la de una decisión ya sustituida, el caso vuelve a la cola y se le contesta', async () => {
    const { moderation, caseId, affected, reporter } = await twoAppeals();
    await moderation.decisions.resolveAppeal(affected, MOD_B, revoke);
    await moderation.decisions.resolveAppeal(reporter, MOD_B, revoke);
    expect((await moderation.cases.summary(caseId)).status).toBe('abierto');
    expect((await moderation.mine.get(MARTA)).reports[0]).toMatchObject({
      closed: false,
      decision: null,
      appeal: 'revocada',
      appealResolution: revoke.resolution,
    });
    const kinds = async (accountId: string) =>
      (await moderation.center.notices!({ accountId, sessionId: '' })).map((n) => n.kind);
    expect(await kinds(MARTA)).toContain('seguridad.appeal');
    expect(await kinds(ADRIAN)).toEqual(['seguridad.appeal']);
  });

  it('dos reclamaciones ganadas no dejan a un equipo de dos sin nadie que decida (JOR-01)', async () => {
    const { moderation } = await createTestModeration();
    const { cases, decisions, intake } = moderation;
    const caseId = await intake.report(report());
    for (const [decider, resolver] of [
      [MOD_A, MOD_B],
      [MOD_B, MOD_A],
    ] as const) {
      await decisions.decide(caseId, decider, decision('sin-infraccion'));
      const appeal = await decisions.appeal(MARTA, caseId, { text: 'Sigue molestando.' });
      await decisions.resolveAppeal(appeal, resolver, revoke);
      const { cases: queued } = await cases.queue();
      expect(await decisions.withMine(decider, queued)).toMatchObject([{ mine: false }]);
      expect(await decisions.withMine(resolver, queued)).toMatchObject([{ mine: true }]);
    }
  });

  it('a quien se le da la razón no le queda nada que reclamar; a quien denunció, sí (JOR-02)', async () => {
    const { moderation } = await createTestModeration();
    const caseId = await moderation.intake.report(report());
    await moderation.decisions.decide(caseId, MOD_A, decision('sin-infraccion'));
    await expect(
      moderation.decisions.appeal(ADRIAN, caseId, { text: 'Quiero otra.' }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await moderation.decisions.appeal(MARTA, caseId, { text: 'Sí es publicidad.' });
  });

  it('muchas denuncias archivadas no tapan la medida que sí tiene (RIN-01)', async () => {
    const { moderation } = await createTestModeration();
    const measured = await moderation.intake.report(report());
    await moderation.decisions.decide(measured, MOD_A, decision('restringir'));
    for (let n = 100; n < 151; n += 1) {
      const target = { target: 'publicacion', targetId: id(n) } as const;
      const archived = await moderation.intake.report(report(target));
      await moderation.decisions.decide(archived, MOD_A, decision('sin-infraccion'));
    }
    const { decisions: mine } = await moderation.mine.get(ADRIAN);
    expect(mine.map(({ caseId }) => caseId)).toEqual([measured]);
  });

  it('de cualquier contenido se guarda lo que decía al denunciarlo, aunque no dijera nada (RED10-01, RED10-05)', async () => {
    const { moderation, social } = await createTestModeration();
    let text: string | null = 'Vendo entradas falsas.';
    social.evidence = async () => ({ text, mediaIds: [], messages: [], told: [] });
    const said = async (n: number) => {
      const target = { target: 'publicacion', targetId: id(n) } as const;
      const caseId = await moderation.intake.report(report(target));
      return async () => (await moderation.cases.detail(caseId)).changedFrom;
    };
    const written = await said(20);
    expect(await written()).toEqual([]);
    text = null;
    const silent = await said(21);
    expect(await written()).toEqual(['Vendo entradas falsas.']);
    expect(await silent()).toEqual([]);
  });

  it('en la lista de decididos se ve qué se decidió y quién (JOR-08)', async () => {
    const { moderation } = await createTestModeration();
    const caseId = await moderation.intake.report(report());
    await moderation.decisions.decide(caseId, MOD_A, decision('avisar'));
    await moderation.decisions.reopen(caseId);
    await moderation.decisions.decide(caseId, MOD_B, decision('restringir'));
    expect(await moderation.cases.resolved()).toMatchObject([
      { id: caseId, decision: { action: 'restringir', staffId: MOD_B } },
    ]);
  });
});

/** Adrián, restringido por un caso ya cerrado, y con otra denuncia igual abierta. */
async function reportedAgain() {
  const { moderation, accounts } = await createTestModeration();
  const first = await moderation.intake.report(report());
  await moderation.decisions.decide(first, MOD_A, decision('restringir'));
  return { moderation, accounts, first, second: await moderation.intake.report(report()) };
}

describe('nada se decide sin haberlo leído, y toda medida se puede deshacer (ronda 8)', () => {
  it('si llega un aviso mientras se lee el caso, no se cierra hasta leerlo (CAR-01)', async () => {
    const { moderation } = await createTestModeration();
    const caseId = await moderation.intake.report(report());
    const { revision: seen } = await moderation.cases.detail(caseId);
    // La misma persona denuncia otra vez: no suma una denuncia, pero cambia el motivo.
    await moderation.intake.report(report({ reason: 'menor' }));
    await expect(
      moderation.decisions.decide(caseId, MOD_A, decision('sin-infraccion'), { seen }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(
      moderation.decisions.hold(caseId, MOD_A, decision('cerrar'), seen),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    const now = await moderation.cases.detail(caseId);
    expect(now.case).toMatchObject({ status: 'abierto', reason: 'menor' });
    await moderation.decisions.decide(caseId, MOD_A, decision('cerrar'), { seen: now.revision });
    expect(await moderation.cases.summary(caseId)).toMatchObject({ status: 'resuelto' });
  });

  it('una medida que falla a medias se deshace sola, y la decisión siguiente también la corrige (CAR-02)', async () => {
    const { moderation, accounts, social } = await createTestModeration();
    const target = { target: 'publicacion', targetId: id(9) } as const;
    const caseId = await moderation.intake.report(report(target));
    const broken = new Error('sin conexión');
    const remove = jest.spyOn(social, 'remove').mockImplementation(async () => {
      social.removed.add(id(9));
      throw broken;
    });
    const attempt = () => moderation.decisions.decide(caseId, MOD_A, decision('retirar'));
    await expect(attempt()).rejects.toBe(broken);
    expect(social.removed.has(id(9))).toBe(false);

    // El servidor se cae entre las dos bases: nadie llega a deshacerlo hasta la decisión siguiente.
    const restore = jest.spyOn(social, 'restore').mockRejectedValueOnce(broken);
    await expect(attempt()).rejects.toBe(broken);
    await accounts.close(ADRIAN, false);
    expect(social.removed.has(id(9))).toBe(true);
    remove.mockRestore();
    await moderation.decisions.decide(caseId, MOD_A, decision('sin-infraccion'));
    expect(restore).toHaveBeenCalled();
    expect(social.removed.has(id(9))).toBe(false);
    expect(accounts.state.has(ADRIAN)).toBe(false);
  });

  it('un caso dice cuántos hubo antes sobre lo mismo y si denuncia la misma persona', async () => {
    const { moderation } = await createTestModeration();
    const previous = async (caseId: string) => (await moderation.cases.detail(caseId)).previous;
    const first = await moderation.intake.report(report());
    expect(await previous(first)).toEqual({ cases: 0, dismissed: 0, sameReporter: false });
    await moderation.decisions.decide(first, MOD_A, decision('sin-infraccion'));
    const second = await moderation.intake.report(report({ reporterId: id(2) }));
    expect(await previous(second)).toEqual({ cases: 1, dismissed: 1, sameReporter: false });
    await moderation.decisions.decide(second, MOD_A, decision('avisar'));
    const third = await moderation.intake.report(report());
    expect(await previous(third)).toEqual({ cases: 2, dismissed: 1, sameReporter: true });
  });

  it('reabrir con otro caso abierto de lo mismo deja que ese lo decida todo (RED-01)', async () => {
    const { moderation, accounts, first, second } = await reportedAgain();
    // Uno aparte, sobre otra cosa de la misma cuenta.
    const apart = await moderation.intake.report(
      report({ target: 'publicacion', targetId: id(9) }),
    );
    expect((await moderation.cases.detail(second)).elsewhere).toMatchObject([
      { id: first, action: 'restringir', joined: false },
    ]);
    const { revision: seen } = await moderation.cases.detail(second);
    expect(await moderation.decisions.reopen(first)).toBe(second);
    // Quien ya leía el segundo creía que decidir en él no tocaba la restricción (REP9-01).
    expect((await moderation.cases.detail(second)).elsewhere).toMatchObject([{ joined: true }]);
    await expect(
      moderation.decisions.decide(second, MOD_A, decision('avisar'), { seen }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    // Hasta que se decida, la medida sigue, también si se decide otra cosa entretanto.
    await moderation.decisions.decide(apart, MOD_A, decision('avisar'));
    expect(accounts.state.get(ADRIAN)).toBe('restringida');
    await moderation.decisions.decide(second, MOD_A, decision('sin-infraccion'));
    expect(accounts.state.has(ADRIAN)).toBe(false);
    expect((await moderation.cases.detail(second)).elsewhere).toEqual([]);
  });

  it('una decisión que otra persona tomó y reabrió también hay que leerla (REP9-06)', async () => {
    const { moderation, accounts } = await createTestModeration();
    const caseId = await moderation.intake.report(report());
    const { revision: seen } = await moderation.cases.detail(caseId);
    await moderation.decisions.decide(caseId, MOD_B, decision('restringir'), { seen });
    await moderation.decisions.reopen(caseId);
    await expect(
      moderation.decisions.decide(caseId, MOD_A, decision('sin-infraccion'), { seen }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(accounts.state.get(ADRIAN)).toBe('restringida');
  });

  it('ganar una reclamación no cierra las denuncias que nadie ha leído (REP9-03)', async () => {
    const { moderation, accounts } = await createTestModeration();
    const { cases, decisions, intake } = moderation;
    const caseId = await intake.report(report());
    // La misma persona avisa de algo peor mientras el cierre espera a que lo aprueben.
    await decisions.hold(caseId, MOD_A, decision('cerrar'));
    await intake.report(report({ reason: 'menor' }));
    const affected = await decisions.appeal(ADRIAN, caseId, { text: 'No envío nada.' });
    await decisions.resolveAppeal(affected, MOD_B, revoke);
    expect(accounts.state.has(ADRIAN)).toBe(false);
    expect((await cases.queue()).cases).toMatchObject([{ id: caseId, reason: 'menor' }]);

    // Y con el caso ya en la cola porque prosperó lo que reclamó quien denunció.
    await decisions.decide(caseId, MOD_B, decision('restringir'));
    const claims = await Promise.all(
      [MARTA, ADRIAN].map((who) => decisions.appeal(who, caseId, { text: 'No es justo.' })),
    );
    for (const claim of claims) await decisions.resolveAppeal(claim, id(7), revoke);
    expect(accounts.state.has(ADRIAN)).toBe(false);
    expect((await cases.queue()).total).toBe(1);
  });

  it('un caso que no se ha reabierto sigue mandando, y se ve cuál es', async () => {
    const { moderation, accounts, second } = await reportedAgain();
    await moderation.decisions.decide(second, MOD_A, decision('sin-infraccion'));
    expect(accounts.state.get(ADRIAN)).toBe('restringida');
    expect((await moderation.cases.detail(second)).elsewhere).toHaveLength(1);
  });

  it('no se reclama una decisión que no se ha leído, y repetir el envío no cuenta dos veces (CAR-04, CAR-05)', async () => {
    const { moderation, clock } = await createTestModeration();
    const caseId = await moderation.intake.report(report());
    await moderation.decisions.decide(caseId, MOD_A, decision('avisar'));
    const read = async () => (await moderation.mine.get(ADRIAN)).decisions[0]!.decision!.decidedAt;
    const old = await read();
    clock.offsetMs = 1000;
    await moderation.decisions.reopen(caseId);
    await moderation.decisions.decide(caseId, MOD_A, decision('restringir'));
    const appeal = (decidedAt: string, who = ADRIAN) =>
      moderation.decisions.appeal(who, caseId, { text: 'No envío nada.', id: id(20), decidedAt });
    await expect(appeal(old)).rejects.toMatchObject({ code: 'CONFLICT' });
    const now = await read();
    expect(await appeal(now)).toBe(id(20));
    expect(await appeal(now)).toBe(id(20));
    expect(await moderation.decisions.openAppeals(MOD_B)).toHaveLength(1);
    // El id de otra persona no sirve para saber nada.
    await expect(appeal(now, MARTA)).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it('el plazo para reclamar nunca se queda corto de seis meses (CAR-06)', () => {
    const DAY = 86_400_000;
    for (let day = Date.UTC(2027, 0, 1); day < Date.UTC(2028, 11, 31); day += DAY) {
      const until = new Date(day);
      const month = until.getUTCMonth() + 6;
      // El mismo día seis meses después, o el último de ese mes.
      const last = new Date(Date.UTC(until.getUTCFullYear(), month + 1, 0)).getUTCDate();
      until.setUTCDate(1);
      until.setUTCMonth(month, Math.min(new Date(day).getUTCDate(), last));
      expect(day + APPEAL_WINDOW_DAYS * DAY).toBeGreaterThanOrEqual(until.getTime() + DAY / 24);
    }
  });
});
