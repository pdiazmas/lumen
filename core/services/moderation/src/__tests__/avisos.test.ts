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
    [`https://lumen.app/trabajo/oferta/${POST}`, 'oferta', POST],
    [`https://lumen.app/tienda/producto/${POST}`, 'producto', POST],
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
    expect(notices).toEqual([{ url: POST_URL, explanation: notice.explanation }]);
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
    for (let i = 0; i < 5; i += 1) await moderation.intake.notice(notice, null);
    expect(sender.sent).toHaveLength(3);
    clock.offsetMs = 86_400_001;
    await moderation.intake.notice(notice, null);
    expect(sender.sent).toHaveLength(4);
  });

  it('un correo que no sale no pierde el aviso', async () => {
    const { moderation, sender } = await withPost();
    sender.send = () => Promise.reject(new Error('sin red'));
    await moderation.intake.notice(notice, null);
    expect((await moderation.cases.queue()).total).toBe(1);
  });
});
