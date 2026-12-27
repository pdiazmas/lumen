import { contentAt } from '../links';
import { closeTestModeration, createTestModeration } from '../testing';

afterEach(closeTestModeration);

const id = (n: number) => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const MARTA = id(1);
const ADRIAN = id(2);
const MOD = id(3);
const POST = id(4);
const POST_URL = `https://lumen.app/p/${POST}`;

const notice = {
  url: POST_URL,
  explanation: 'Vende entradas falsas para un concierto que no existe.',
  childAbuse: false,
  name: 'Rosa Ferrer',
  email: 'rosa@example.com',
  goodFaith: true as const,
};
const decision = (action: 'retirar' | 'sin-infraccion' | 'avisar') => ({
  action,
  ground: 'ilegal' as const,
  statement: 'Vende entradas de un concierto que no existe.',
});

async function withPost() {
  const env = await createTestModeration();
  env.social.owners.set(POST, ADRIAN);
  return env;
}

describe('avisos de contenido ilegal (USO-06, DSA art. 16)', () => {
  test.each([
    [POST_URL, 'publicacion', POST],
    [`lumen://social/publicacion/${POST}/?de=chat`, 'publicacion', POST],
    ['https://www.lumen.app/u/marta', 'cuenta', 'marta'],
    ['https://lumen.app/u/@Marta', 'cuenta', 'marta'],
    [`https://lumen.app/trabajo/oferta/${POST}`, 'oferta', POST],
    [`https://lumen.app/tienda/producto/${POST}`, 'producto', POST],
    [`https://lumen.app/tienda/tiendas/${POST}`, 'cuenta', POST],
    [`https://lumen.app/comida/restaurante/${POST}`, 'local', POST],
    [`https://lumen.app/comida/lista/${POST}`, 'lista', POST],
    [`https://lumen.app/trabajo/empresa/${POST}`, 'cuenta', POST],
  ])('%s lleva a su contenido', (url, target, ref) => {
    expect(contentAt(url)).toMatchObject({ target, ref });
  });

  test.each([
    `https://otra.example/p/${POST}`,
    'https://lumen.app/p/no-es-un-id',
    'https://lumen.app/ajustes',
  ])('%s no lleva a nada', (url) => {
    expect(contentAt(url)).toBeNull();
  });

  it('el caso es del contenido avisado: se retira y se contesta, sin los motivos', async () => {
    const { moderation, social, sender } = await withPost();
    const caseId = await moderation.intake.notice(notice, null);
    const { case: item, notices } = await moderation.cases.detail(caseId);
    expect(item).toMatchObject({ target: 'publicacion', accountId: ADRIAN, detection: 'aviso' });
    expect(notices).toEqual([{ ref: item.ref, url: POST_URL, explanation: notice.explanation }]);
    await moderation.decisions.decide(caseId, MOD, decision('retirar'));
    expect(social.removed.has(POST)).toBe(true);
    expect(sender.sent).toEqual(
      ['notice_received', 'notice_upheld'].map((template) => ({
        address: notice.email,
        template,
        vars: { ref: item.ref },
      })),
    );
  });

  it('sin contenido identificado no hay a quién avisar; al encontrarlo, el caso pasa a ser suyo', async () => {
    const { moderation } = await withPost();
    const caseId = await moderation.intake.notice({ ...notice, url: 'https://lumen.app/' }, null);
    await expect(
      moderation.decisions.decide(caseId, MOD, decision('avisar')),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
    await expect(moderation.intake.link(caseId, 'https://lumen.app/')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    expect(await moderation.intake.link(caseId, POST_URL)).toBe(caseId);
    expect((await moderation.cases.find(caseId)).accountId).toBe(ADRIAN);
    await expect(moderation.intake.link(caseId, POST_URL)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
  });

  it('si ya había un caso abierto sobre ese contenido, el aviso se suma a él', async () => {
    const { moderation, sender } = await withPost();
    const open = await moderation.intake.report({
      origin: 'social',
      target: 'publicacion',
      targetId: POST,
      accountId: ADRIAN,
      reporterId: MARTA,
      reason: 'fraude',
      sourceId: null,
      text: null,
    });
    const caseId = await moderation.intake.notice({ ...notice, url: 'https://lumen.app/' }, null);
    expect(await moderation.intake.link(caseId, POST_URL)).toBe(open);
    const { cases, total } = await moderation.cases.queue();
    expect(total).toBe(1);
    expect(cases[0]).toMatchObject({ id: open, reports: 2, urgent: true });
    await moderation.decisions.decide(open, MOD, decision('sin-infraccion'));
    expect(sender.sent.at(-1)).toMatchObject({ template: 'notice_dismissed' });
  });

  it('el formulario público no sirve para llenar el correo de otra persona', async () => {
    const { moderation, sender, clock } = await withPost();
    const from = (email: string) => moderation.intake.notice({ ...notice, email }, null);
    for (let i = 0; i < 5; i += 1) await from(i % 2 ? 'Rosa@Example.com' : notice.email);
    expect(sender.sent).toHaveLength(3);
    clock.offsetMs = 86_400_001;
    await from(notice.email);
    expect(sender.sent).toHaveLength(4);
    // Ni para gastar el cupo de los códigos con direcciones distintas.
    for (let i = 0; i < 51; i += 1) await from(`rosa${i}@example.com`);
    expect(sender.sent).toHaveLength(3 + 50);
  });

  it('un aviso de menores manda sobre el motivo que ya tenía el caso, y se ve quién dijo qué', async () => {
    const { moderation } = await withPost();
    const report = { origin: 'social' as const, target: 'publicacion' as const, targetId: POST };
    const common = { ...report, accountId: ADRIAN, sourceId: null, text: null };
    await moderation.intake.report({ ...common, reporterId: MARTA, reason: 'spam' });
    const caseId = await moderation.intake.notice({ ...notice, childAbuse: true }, null);
    await moderation.intake.report({ ...common, reporterId: MOD, reason: 'odio' });
    const { case: item, reasons } = await moderation.cases.detail(caseId);
    expect(item).toMatchObject({ reason: 'menor', detection: 'aviso', reports: 3 });
    expect(reasons.map((r) => r.reason).sort()).toEqual(['menor', 'odio', 'spam']);
  });

  it('al decidir sale un correo por dirección, y los avisos de una sola persona cuentan como uno', async () => {
    const { moderation, sender } = await withPost();
    let caseId = '';
    for (const email of ['rosa@example.com', 'Rosa@example.com', 'rosa@example.com'])
      caseId = await moderation.intake.notice({ ...notice, email }, null);
    expect((await moderation.cases.reportCounts([ADRIAN])).get(ADRIAN)).toBe(1);
    sender.sent.length = 0;
    await moderation.decisions.decide(caseId, MOD, decision('retirar'));
    expect(sender.sent).toHaveLength(1);
  });

  it('nadie recibe más de diez decisiones al día aunque usen su correo en muchos avisos', async () => {
    const { moderation, sender, clock } = await withPost();
    const dismiss = async () => {
      const caseId = await moderation.intake.notice({ ...notice, url: 'https://lumen.app/' }, null);
      await moderation.decisions.decide(caseId, MOD, decision('sin-infraccion'));
      return sender.sent.filter((m) => m.template === 'notice_dismissed').length;
    };
    for (let i = 0; i < 11; i += 1) await dismiss();
    expect(await dismiss()).toBe(10);
    clock.offsetMs = 86_400_001;
    expect(await dismiss()).toBe(11);
  });

  it('lo que pasa del tope de hoy se contesta al día siguiente (RES-09)', async () => {
    const { moderation, sender, clock } = await withPost();
    for (let i = 0; i < 11; i += 1) {
      const caseId = await moderation.intake.notice({ ...notice, url: 'https://lumen.app/' }, null);
      await moderation.decisions.decide(caseId, MOD, decision('sin-infraccion'));
    }
    const answered = () => sender.sent.filter((m) => m.template === 'notice_dismissed').length;
    expect(answered()).toBe(10);
    clock.offsetMs = 86_400_001;
    await moderation.retention.purgeExpired();
    await moderation.retention.purgeExpired();
    expect(answered()).toBe(11);
  });

  it('un correo que falla siempre no repite el de los demás (RES-02)', async () => {
    const { moderation, sender } = await withPost();
    await moderation.intake.notice(notice, null);
    const caseId = await moderation.intake.notice({ ...notice, email: 'mala@example.com' }, null);
    sender.sent.length = 0;
    const send = sender.send.bind(sender);
    sender.send = async (to, ...rest) => {
      if (to.address === 'mala@example.com') throw new Error('rechazado');
      return send(to, ...rest);
    };
    await moderation.decisions.decide(caseId, MOD, decision('retirar'));
    await moderation.retention.purgeExpired();
    await moderation.retention.purgeExpired();
    expect(sender.sent).toHaveLength(1);
  });

  it('un aviso vinculado a otro caso conserva su número y lo que ya se decidió', async () => {
    const { moderation, sender } = await withPost();
    const open = await moderation.intake.notice(notice, null);
    const other = await moderation.intake.notice(
      { ...notice, email: 'pau@example.com', url: 'https://lumen.app/' },
      null,
    );
    const { ref } = await moderation.cases.summary(other);
    await moderation.decisions.decide(other, MOD, decision('sin-infraccion'));
    // Ya decidido no se vincula: habría que reabrirlo.
    await expect(moderation.intake.link(other, POST_URL)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await moderation.decisions.reopen(other);
    expect(await moderation.intake.link(other, POST_URL)).toBe(open);
    expect((await moderation.cases.detail(other)).decisions).toHaveLength(1);
    expect((await moderation.cases.summary(other)).status).toBe('resuelto');
    expect(await moderation.cases.byRef(Number(ref.slice(2)))).toBe(open);
    await moderation.decisions.decide(open, MOD, decision('retirar'));
    expect(
      sender.sent.filter((m) => m.address === 'pau@example.com').map((m) => m.vars.ref),
    ).toEqual([ref, ref, ref]);
  });

  it('los avisos sin contenido no tapan una denuncia de menores, y la cola sigue en otra página', async () => {
    const { moderation } = await withPost();
    for (let i = 0; i < 101; i += 1)
      await moderation.intake.notice(
        { ...notice, childAbuse: true, email: null, name: null, url: 'https://lumen.app/' },
        null,
      );
    const real = await moderation.intake.report({
      origin: 'social',
      target: 'publicacion',
      targetId: POST,
      accountId: ADRIAN,
      reporterId: MARTA,
      reason: 'menor',
      sourceId: null,
      text: null,
    });
    const first = await moderation.cases.queue();
    expect(first.total).toBe(102);
    expect(first.cases[0]!.id).toBe(real);
    // Decidir el último de la página no cambia por dónde sigue la siguiente (CON-04).
    await moderation.decisions.decide(first.cases.at(-1)!.id, MOD, decision('sin-infraccion'));
    const second = await moderation.cases.queue(undefined, first.next!);
    expect(second).toMatchObject({ total: 101, next: null });
    expect(second.cases).toHaveLength(2);
    await expect(moderation.cases.queue(undefined, 'otra-cosa')).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    expect(new Set([...first.cases, ...second.cases].map((c) => c.id)).size).toBe(102);
  });

  it('si la cuenta avisada se borra, se le dice a quien avisó', async () => {
    const { moderation, sender } = await withPost();
    await moderation.intake.notice(notice, MARTA);
    await moderation.retention.purgeAccount(ADRIAN);
    expect(sender.sent.at(-1)).toMatchObject({ template: 'notice_gone' });
    expect((await moderation.mine.get(MARTA)).reports).toMatchObject([
      { closed: true, decision: null },
    ]);
  });

  it('un correo que no sale no pierde el aviso', async () => {
    const { moderation, sender } = await withPost();
    sender.send = () => Promise.reject(new Error('sin red'));
    await moderation.intake.notice(notice, null);
    expect((await moderation.cases.queue()).total).toBe(1);
  });

  it('una decisión que no pudo contarse se cuenta en la pasada siguiente, una sola vez', async () => {
    const { moderation, sender } = await withPost();
    const { send } = sender;
    await moderation.intake.notice(notice, null);
    const [item] = (await moderation.cases.queue()).cases;
    sender.send = () => Promise.reject(new Error('sin red'));
    await moderation.decisions.decide(item!.id, MOD, decision('sin-infraccion'));
    sender.send = send;
    const before = sender.sent.length;
    await moderation.retention.purgeExpired();
    await moderation.retention.purgeExpired();
    expect(sender.sent.slice(before)).toMatchObject([{ template: 'notice_dismissed' }]);
  });

  it('una contestación cortada porque el servidor se paró se manda después, y dos pasadas a la vez no la repiten (DOR-03)', async () => {
    const { moderation, sender, clock } = await withPost();
    const caseId = await moderation.intake.notice(notice, null);
    const send = sender.send.bind(sender);
    // El proceso muere con el correo a medias: ni sale ni falla.
    sender.send = () => new Promise(() => {});
    void moderation.decisions.decide(caseId, MOD, decision('sin-infraccion'));
    while ((await moderation.cases.summary(caseId)).status === 'abierto');
    await new Promise((resolve) => setTimeout(resolve, 50));
    sender.send = send;
    const before = sender.sent.length;
    await moderation.retention.purgeExpired();
    expect(sender.sent).toHaveLength(before);
    clock.offsetMs = 11 * 60_000;
    await Promise.all([moderation.retention.purgeExpired(), moderation.retention.purgeExpired()]);
    expect(sender.sent.slice(before)).toMatchObject([{ template: 'notice_dismissed' }]);
  });

  it('a quien avisa mucho se le contesta todo: lo que espera por el tope va junto (RED-07)', async () => {
    const { moderation, sender, clock, social } = await withPost();
    const refs = new Set<string>();
    for (let i = 0; i < 90; i += 1) {
      social.owners.set(id(100 + i), ADRIAN);
      const url = `https://lumen.app/p/${id(100 + i)}`;
      const caseId = await moderation.intake.notice({ ...notice, url }, null);
      refs.add((await moderation.cases.summary(caseId)).ref);
      await moderation.decisions.decide(caseId, MOD, decision('sin-infraccion'));
    }
    const answered = () =>
      sender.sent
        .filter(({ template }) => template === 'notice_dismissed')
        .flatMap(({ vars }) => vars.ref!.split(', '));
    expect(answered()).toHaveLength(10);
    await moderation.retention.purgeExpired();
    expect(answered()).toHaveLength(10);
    clock.offsetMs = 86_400_001;
    await moderation.retention.purgeExpired();
    expect(new Set(answered())).toEqual(refs);
    expect(answered()).toHaveLength(90);
    expect(sender.sent.at(-1)!.vars.ref!.split(', ')).toHaveLength(80);
  });
});
