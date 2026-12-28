import {
  DAY,
  LAIA,
  MARTA,
  POL,
  UNTIL_SHIFT,
  bank,
  env,
  finalist,
  identity,
  join,
  later,
  noticesOf,
  offer,
  signedShift,
  trabajo,
} from './harness';

const REFUSED = { code: 'SHIFTS_UNPAID' };

describe('Lo que se debe al irse (NUC-14)', () => {
  it('dice lo que debe la empresa y lo que le deben a la persona', async () => {
    const { id } = await signedShift();
    expect(await trabajo().contracts.settlement(LAIA)).toEqual({
      toPay: [],
      toWait: [],
      toCollect: [],
    });
    later(UNTIL_SHIFT);
    const owner = await trabajo().contracts.settlement(LAIA);
    expect(owner.toPay).toMatchObject([{ id, side: 'empresa', totalCents: 5500 }]);
    expect(owner.toCollect).toEqual([]);
    const worker = await trabajo().contracts.settlement(MARTA);
    expect(worker.toCollect).toMatchObject([{ id, side: 'trabajador' }]);
    await trabajo().contracts.pay(LAIA, id);
    expect((await trabajo().contracts.settlement(LAIA)).toPay).toEqual([]);
    expect((await trabajo().contracts.settlement(MARTA)).toCollect).toEqual([]);
  });

  it('lo que se debe a quien no tiene cuenta se dice aparte y no retiene a nadie', async () => {
    const { id, company } = await signedShift();
    await join(company.id, POL, 'pol');
    later(UNTIL_SHIFT + DAY);
    bank.without.add(MARTA);
    expect(await trabajo().contracts.settlement(LAIA)).toMatchObject({
      toPay: [],
      toWait: [{ id }],
    });
    expect(await noticesOf(MARTA)).toContain('trabajo.collect:null');
    await expect(trabajo().assertSettled(LAIA)).resolves.toBeUndefined();
    await expect(trabajo().companies.transfer(LAIA, company.id, POL)).resolves.toBeUndefined();
    bank.without.clear();
    expect(await noticesOf(MARTA)).not.toContain('trabajo.collect:null');
  });

  it('si la empresa cierra sin pagar, quien trabajó se entera y no lo sigue esperando', async () => {
    await signedShift();
    later(UNTIL_SHIFT + DAY);
    bank.without.add(MARTA);
    await trabajo().purgeAccount(LAIA);
    expect((await trabajo().contracts.listMine(MARTA)).contracts[0]).toMatchObject({
      companyGone: true,
    });
    expect((await trabajo().contracts.listMine(MARTA)).contracts[0]).not.toHaveProperty(
      'needsAccount',
    );
    expect((await trabajo().contracts.settlement(MARTA)).toCollect).toEqual([]);
    expect(await noticesOf(MARTA)).toContain('trabajo.unpaid:null');
    later(8 * DAY);
    expect(await noticesOf(MARTA)).not.toContain('trabajo.unpaid:null');
  });

  it('con una medida se paga primero si llega; si no llega, no se la retiene para siempre', async () => {
    const { id } = await signedShift();
    later(UNTIL_SHIFT);
    identity.restricted.add(LAIA);
    await expect(trabajo().assertSettled(LAIA)).rejects.toMatchObject(REFUSED);
    expect(await trabajo().owedWages(LAIA)).toBe(5500);
    bank.balanceCents = 5499;
    expect(await trabajo().owedWages(LAIA)).toBe(0);
    await expect(trabajo().assertSettled(LAIA)).resolves.toBeUndefined();
    bank.balanceCents = 5500;
    await trabajo().contracts.pay(LAIA, id);
    await expect(trabajo().assertSettled(LAIA)).resolves.toBeUndefined();
  });

  it('sin medida se paga siempre, y con Banco apagado no se puede exigir', async () => {
    await signedShift();
    later(UNTIL_SHIFT);
    bank.balanceCents = 0;
    await expect(trabajo().assertSettled(LAIA)).rejects.toMatchObject(REFUSED);
    env.trabajo.ctx.wallet = undefined;
    await expect(trabajo().assertSettled(LAIA)).resolves.toBeUndefined();
  });
});

describe('Lo que se ve de una cuenta con una medida', () => {
  it('la empresa se queda con el nombre y solo puede descartarla', async () => {
    const { applicationId, job } = await finalist();
    identity.restricted.add(MARTA);
    const [seen] = (await trabajo().applications.applicants(LAIA, job.id)).applicants;
    expect(seen).toMatchObject({
      away: true,
      profile: { name: 'Marta Vila', headline: '–', skills: [], experience: [] },
      coverLetter: '',
      answers: [],
      rating: null,
    });
    await expect(
      trabajo().applications.setStatus(LAIA, applicationId, 'finalista'),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
    await trabajo().applications.setStatus(LAIA, applicationId, 'descartada');
    // El titular pudo ser el motivo: tampoco vuelve en la copia de la descartada.
    const [after] = (await trabajo().applications.applicants(LAIA, job.id)).applicants;
    expect(after!.profile).toMatchObject({ name: 'Marta Vila', headline: '–' });
  });

  it('la copia dice lo que la empresa conserva de quien descartó, y de cuál se retiró', async () => {
    const { applicationId } = await finalist();
    await trabajo().applications.setStatus(LAIA, applicationId, 'descartada');
    expect(await trabajo().exportAccount(MARTA)).toMatchObject({
      applicationForms: [
        { keptByCompany: { name: 'Marta Vila' }, respondedAt: expect.any(Date) as Date },
      ],
    });
    await trabajo().applications.withdraw(MARTA, applicationId);
    expect(await trabajo().exportAccount(MARTA)).toMatchObject({
      discardedApplications: [{ company: 'Taverna Laia', status: 'descartada' }],
    });
  });
});

describe('Quien recibe una empresa', () => {
  it('se entera, también si la hereda, y solo mientras es suya', async () => {
    const { company } = await finalist();
    await join(company.id, POL, 'pol');
    await trabajo().companies.transfer(LAIA, company.id, POL);
    expect(await noticesOf(POL)).toContain('trabajo.owner:null');
    await trabajo().companies.transfer(POL, company.id, LAIA);
    expect(await noticesOf(POL)).not.toContain('trabajo.owner:null');
    later(8 * DAY);
    await trabajo().purgeAccount(LAIA);
    expect(await noticesOf(POL)).toContain('trabajo.owner:null');
  });
});

it('quien modera lee la oferta entera, con sus preguntas', async () => {
  const { company } = await finalist();
  const job = await trabajo().jobs.publish(LAIA, company.id, offer());
  const { text } = await trabajo().moderation.evidence('oferta', job.id);
  for (const part of ['Taverna Laia', 'cocina', '¿Tienes carné de manipulador? · Sí · No', '18500'])
    expect(text).toContain(part);
});
