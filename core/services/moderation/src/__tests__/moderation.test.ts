import { APPEAL_WINDOW_DAYS, type DecisionRequest } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import type { ReportInput } from '../index';
import { closeTestModeration, createTestModeration } from '../testing';

afterEach(closeTestModeration);

const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const MARTA = id(1);
const LAIA = id(2);
const ADRIAN = id(3);
const POST = id(4);
const MOD_A = id(5);
const MOD_B = id(6);

const report = (over: Partial<ReportInput> = {}): ReportInput => ({
  origin: 'social',
  target: 'publicacion',
  targetId: POST,
  accountId: ADRIAN,
  reporterId: MARTA,
  reason: 'fraude',
  sourceId: null,
  text: null,
  ...over,
});

const remove: DecisionRequest = {
  action: 'retirar',
  ground: 'condiciones',
  statement: 'La publicación pide pagos por adelantado, algo que prohíben las condiciones.',
};

describe('moderación (TRV-07, TRV-22, CUM-02)', () => {
  it('junta las denuncias sobre lo mismo en un caso, una por persona, y lo marca urgente si la revisión coincide', async () => {
    const { moderation } = await createTestModeration();
    const first = await moderation.intake.report(report());
    const second = await moderation.intake.report(
      report({ reporterId: LAIA, text: 'Paga por adelantado con bizum y te lo envío' }),
    );
    expect(second).toBe(first);
    await moderation.intake.report(report());
    const [item] = (await moderation.cases.queue()).cases;
    expect(item).toMatchObject({ id: first, reports: 2, urgent: true, detection: 'usuario' });
    expect(item!.ref).toMatch(/^M-\d+$/);
  });

  it('la revisión automática abre caso solo si detecta algo y no retira nada', async () => {
    const { moderation, social } = await createTestModeration();
    const target = { origin: 'social' as const, target: 'comentario' as const, accountId: ADRIAN };
    expect(
      await moderation.intake.screen({ ...target, targetId: uuidv7() }, 'Qué foto más bonita'),
    ).toBeNull();
    const caseId = await moderation.intake.screen(
      { ...target, targetId: uuidv7() },
      'Gana dinero rápido, haz clic aquí',
    );
    expect(caseId).not.toBeNull();
    expect((await moderation.cases.queue()).cases[0]).toMatchObject({
      detection: 'automatica',
      reason: 'spam',
    });
    expect(social.removed.size).toBe(0);
  });

  it('decidir aplica la medida, cierra el caso y explica si hubo detección automática', async () => {
    const { moderation, social, accounts } = await createTestModeration();
    const caseId = await moderation.intake.report(report());
    await moderation.decisions.decide(caseId, MOD_A, remove);
    expect(social.removed.has(POST)).toBe(true);
    await expect(moderation.decisions.decide(caseId, MOD_A, remove)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    const account = await moderation.intake.report(
      report({ target: 'cuenta', targetId: ADRIAN, reason: 'suplantacion' }),
    );
    await moderation.decisions.decide(account, MOD_A, { ...remove, action: 'cerrar' });
    expect(accounts.state.get(ADRIAN)).toBe('cerrada');
    const detail = await moderation.cases.detail(caseId);
    expect(detail.case.status).toBe('resuelto');
    expect(detail.evidence.text).toBe('pruebas de 0 denuncias');
    expect(detail.decisions[0]).toMatchObject({ action: 'retirar', automatedDetection: false });
  });

  it('no se puede retirar lo que no es contenido retirable, como los mensajes cifrados', async () => {
    const { moderation } = await createTestModeration();
    const caseId = await moderation.intake.report(
      report({ origin: 'nucleo', target: 'mensajes', targetId: ADRIAN, reason: 'acoso' }),
    );
    await expect(moderation.decisions.decide(caseId, MOD_A, remove)).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
  });

  it('una cuenta verificada como menor abre un solo caso, primero en la cola (LEG-02)', async () => {
    const { moderation, clock } = await createTestModeration();
    const found = (accountId: string) => ({ accountId, since: clock.now() });
    const adrian = found(ADRIAN);
    await moderation.intake.minors([]);
    await moderation.intake.minors([adrian]);
    await moderation.intake.minors([adrian, found(LAIA)]);
    const { cases: open } = await moderation.cases.queue();
    expect(open).toHaveLength(2);
    expect(open[0]).toMatchObject({
      origin: 'nucleo',
      target: 'cuenta',
      reason: 'menor',
      detection: 'automatica',
    });
    const own = open.find(({ accountId }) => accountId === ADRIAN)!;
    await moderation.decisions.decide(own.id, MOD_A, {
      action: 'sin-infraccion',
      ground: 'condiciones',
      statement: 'La cuenta ya no entra en los pilares para mayores.',
    });
    // Resuelto, no se vuelve a abrir en cada pasada.
    await moderation.intake.minors([adrian]);
    expect((await moderation.cases.queue()).total).toBe(1);
    // Repetida y otra vez menor: es un resultado nuevo.
    clock.offsetMs += 60_000;
    await moderation.intake.minors([found(ADRIAN)]);
    expect((await moderation.cases.queue()).total).toBe(2);
  });

  it('una denuncia de «menor» ya resuelta no tapa lo que diga la verificación (ESP9-02)', async () => {
    const { moderation, clock } = await createTestModeration();
    const target = { origin: 'nucleo', target: 'cuenta', targetId: ADRIAN } as const;
    const reported = await moderation.intake.report(report({ ...target, reason: 'menor' }));
    await moderation.decisions.decide(reported, MOD_A, {
      action: 'sin-infraccion',
      ground: 'condiciones',
      statement: 'No hay nada que lo indique en su perfil.',
    });
    const minor = { accountId: ADRIAN, since: clock.now() };
    await moderation.intake.minors([minor]);
    await moderation.intake.minors([minor]);
    const { cases: open } = await moderation.cases.queue();
    expect(open).toMatchObject([{ accountId: ADRIAN, detection: 'automatica' }]);
    expect((await moderation.cases.detail(open[0]!.id)).revision).toBe(0);
  });

  it('un aviso de «menor» cerrado no cuenta como resultado de la verificación (REG10-01)', async () => {
    const { moderation, clock } = await createTestModeration({
      webHosts: ['lumen.app'],
      accountByUsername: async () => ADRIAN,
    });
    const caseId = await moderation.intake.notice(
      {
        url: 'https://lumen.app/u/adrian',
        explanation: 'Parece menor de edad y está en la app.',
        name: null,
        email: null,
        childAbuse: true,
        goodFaith: true,
        language: 'es',
      },
      null,
    );
    const minor = { accountId: ADRIAN, since: clock.now() };
    await moderation.intake.minors([minor]);
    expect((await moderation.cases.queue()).cases).toMatchObject([{ id: caseId }]);
    await moderation.decisions.decide(caseId, MOD_A, {
      action: 'sin-infraccion',
      ground: 'condiciones',
      statement: 'No hay nada que lo indique en su perfil.',
    });
    await moderation.intake.minors([minor]);
    await moderation.intake.minors([minor]);
    expect((await moderation.cases.queue()).cases).toMatchObject([{ detection: 'automatica' }]);
  });

  it('corregir un «menor» obliga a releer el caso, y con una medida puesta lo devuelve a la cola (ESP9-03)', async () => {
    const { moderation, clock } = await createTestModeration();
    await moderation.intake.minors([{ accountId: ADRIAN, since: clock.now() }]);
    const { id } = (await moderation.cases.queue()).cases[0]!;
    await moderation.decisions.minorCorrected(ADRIAN);
    expect((await moderation.cases.detail(id)).revision).toBe(1);
    await moderation.decisions.decide(id, MOD_A, {
      action: 'restringir',
      ground: 'condiciones',
      statement: 'La verificación dice que es menor de edad.',
    });
    expect((await moderation.cases.queue()).total).toBe(0);
    await moderation.decisions.minorCorrected(ADRIAN);
    expect((await moderation.cases.queue()).cases).toMatchObject([{ id }]);
  });

  it('reclamar: una vez, dentro de plazo y solo quien está implicado', async () => {
    const { moderation, clock } = await createTestModeration();
    const caseId = await moderation.intake.report(report());
    const text = { text: 'No pedía dinero, era un sorteo entre amigos.' };
    await expect(moderation.decisions.appeal(ADRIAN, caseId, text)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await moderation.decisions.decide(caseId, MOD_A, remove);
    await expect(moderation.decisions.appeal(LAIA, caseId, text)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const decidedAt = clock.now().getTime();
    clock.offsetMs = (APPEAL_WINDOW_DAYS - 1) * 86_400_000;
    await moderation.decisions.appeal(ADRIAN, caseId, text);
    await expect(moderation.decisions.appeal(ADRIAN, caseId, text)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    // El plazo que se enseña es el que se aplica.
    const { appealUntil } = (await moderation.mine.get(ADRIAN)).decisions[0]!.decision!;
    const shown = new Date(appealUntil).getTime() - decidedAt;
    expect(Math.round(shown / 86_400_000)).toBe(APPEAL_WINDOW_DAYS);
    clock.offsetMs = (APPEAL_WINDOW_DAYS + 1) * 86_400_000;
    await expect(moderation.decisions.appeal(MARTA, caseId, text)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('la reclamación la resuelve otra persona; si prospera se deshace la medida', async () => {
    const { moderation, social } = await createTestModeration();
    const caseId = await moderation.intake.report(report());
    await moderation.decisions.decide(caseId, MOD_A, remove);
    const appealId = await moderation.decisions.appeal(ADRIAN, caseId, {
      text: 'No pedía dinero, era un sorteo entre amigos.',
    });
    const resolution = {
      outcome: 'revocada' as const,
      resolution: 'Era un sorteo sin pagos: la publicación vuelve a estar visible.',
    };
    await expect(
      moderation.decisions.resolveAppeal(appealId, MOD_A, resolution),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await moderation.decisions.resolveAppeal(appealId, MOD_B, resolution);
    expect(social.removed.has(POST)).toBe(false);
    const detail = await moderation.cases.detail(caseId);
    expect(detail.decisions.map((d) => d.action)).toEqual(['retirar', 'sin-infraccion']);
    expect(detail.appeals[0]).toMatchObject({ by: 'afectada', status: 'revocada' });
  });

  it('si prospera la reclamación de quien denunció, el caso vuelve a la cola', async () => {
    const { moderation } = await createTestModeration();
    const caseId = await moderation.intake.report(report());
    await moderation.decisions.decide(caseId, MOD_A, { ...remove, action: 'sin-infraccion' });
    const appealId = await moderation.decisions.appeal(MARTA, caseId, {
      text: 'Me pidió un bizum por privado al ver la publicación.',
    });
    await moderation.decisions.resolveAppeal(appealId, MOD_B, {
      outcome: 'revocada',
      resolution: 'Hay indicios de estafa: el caso vuelve a revisión.',
    });
    expect((await moderation.cases.queue()).cases.map((c) => c.id)).toEqual([caseId]);
  });

  it('cada persona ve sus denuncias y las decisiones sobre lo suyo, también en el centro', async () => {
    const { moderation } = await createTestModeration();
    const caseId = await moderation.intake.report(report());
    expect((await moderation.mine.get(MARTA)).reports[0]).toMatchObject({
      caseId,
      decision: null,
    });
    await moderation.decisions.decide(caseId, MOD_A, remove);
    const marta = await moderation.mine.get(MARTA);
    // A quien denunció, el resultado; los motivos pueden llevar datos de la otra persona (PRI-05).
    expect(marta.reports[0]!.decision).toMatchObject({ action: 'retirar', statement: '' });
    const adrian = await moderation.mine.get(ADRIAN);
    expect(adrian.decisions).toMatchObject([{ decision: { statement: remove.statement } }]);
    expect(adrian.reports).toHaveLength(0);
    const notices = await moderation.center.notices!({ accountId: ADRIAN, sessionId: 's' });
    expect(notices[0]).toMatchObject({
      kind: 'seguridad.measure',
      ref: caseId,
      detail: 'retirar',
    });
  });

  it('los avisos de la DSA abren un caso urgente con la dirección y la explicación', async () => {
    const { moderation } = await createTestModeration();
    const caseId = await moderation.intake.notice(
      {
        url: 'https://lumen.example/social/p/1',
        explanation: 'Vende entradas falsas para un concierto que no existe.',
        childAbuse: false,
        name: 'Rosa Ferrer',
        email: 'rosa@example.com',
        goodFaith: true,
      },
      null,
    );
    const detail = await moderation.cases.detail(caseId);
    expect(detail.case).toMatchObject({ target: 'enlace', detection: 'aviso', urgent: true });
    expect(detail.notices[0]?.url).toBe('https://lumen.example/social/p/1');
  });

  it('el informe de transparencia cuenta casos, decisiones y reclamaciones del periodo', async () => {
    const { moderation } = await createTestModeration();
    const from = new Date(Date.now() - 60_000);
    const caseId = await moderation.intake.report(report());
    await moderation.intake.report(report({ targetId: uuidv7(), reason: 'acoso' }));
    await moderation.decisions.decide(caseId, MOD_A, remove);
    await moderation.decisions.appeal(ADRIAN, caseId, { text: 'Era un sorteo entre amigos.' });
    const out = await moderation.transparency.report(from, new Date(Date.now() + 60_000));
    expect(out.casesByReason).toEqual({ fraude: 1, acoso: 1 });
    expect(out.decisionsByAction).toEqual({ retirar: 1 });
    expect(out.appeals).toEqual({ abierta: 1 });
    expect(out.medianHoursToDecision).toBeGreaterThanOrEqual(0);
  });

  it('la ficha de una cuenta junta sus casos, decisiones y números de caso abiertos', async () => {
    const { moderation } = await createTestModeration();
    const caseId = await moderation.intake.report(report());
    await moderation.intake.report(report({ reporterId: LAIA }));
    const other = await moderation.intake.report(report({ targetId: id(9), reason: 'spam' }));
    await moderation.decisions.decide(caseId, MOD_A, remove);
    const { cases, decisions } = await moderation.cases.byAccount(ADRIAN);
    expect(cases.map((c) => c.id).sort()).toEqual([caseId, other].sort());
    expect(decisions).toHaveLength(1);
    const [open] = (await moderation.cases.queue()).cases;
    expect(await moderation.cases.openRefs(ADRIAN)).toEqual([open!.ref]);
    expect((await moderation.cases.reportCounts([ADRIAN])).get(ADRIAN)).toBe(2);
  });
});
