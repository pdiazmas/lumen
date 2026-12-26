import type { EventCreate } from '@lumen/contracts';
import { PEOPLE } from '../testing';
import { HOUR, socialHarness } from './harness';

const { marta: MARTA, laia: LAIA, jordi: JORDI, aina: AINA } = PEOPLE;
const { env, social, later } = socialHarness();

const event = (change: Partial<EventCreate> = {}): EventCreate => ({
  title: 'Calçotada',
  place: 'Masia de Valls',
  startsAt: new Date(env().clock.now().getTime() + 48 * HOUR).toISOString(),
  description: 'Traed babero.',
  guests: [LAIA, JORDI],
  pot: true,
  ...change,
});
/** Laia y Jordi siguen a Marta, que organiza. */
const followers = async () => {
  await social().follows.follow(LAIA, MARTA);
  await social().follows.follow(JORDI, MARTA);
};

describe('Eventos con invitados y bote común (SOC-22)', () => {
  test('solo se invita a quien te sigue, y el evento solo lo ven anfitriona e invitados', async () => {
    await social().follows.follow(LAIA, MARTA);
    await expect(social().events.create(MARTA, event())).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(social().events.create(MARTA, event({ guests: [MARTA] }))).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await social().follows.follow(JORDI, MARTA);
    const created = await social().events.create(MARTA, event());
    expect(created).toMatchObject({
      title: 'Calçotada',
      hosting: true,
      answer: null,
      cancelled: false,
      pot: { totalCents: 0, mineCents: 0 },
    });
    expect(created.guests.map((g) => g.profile.accountId).sort()).toEqual([LAIA, JORDI].sort());
    expect((await social().events.upcoming(LAIA)).map((e) => e.id)).toEqual([created.id]);
    // La invitación sale en el centro de avisos hasta que se contesta.
    const notices = () => social().center.notices!({ accountId: LAIA, sessionId: 's' });
    expect(await notices()).toMatchObject([
      { kind: 'social.event', ref: created.id, actors: [{ accountId: MARTA }], detail: null },
    ]);
    await social().events.reply(LAIA, created.id, 'voy');
    expect(await notices()).toEqual([]);
    expect(await social().events.upcoming(AINA)).toEqual([]);
    await expect(social().events.get(AINA, created.id)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  test('no se crea en el pasado', async () => {
    await followers();
    await expect(
      social().events.create(MARTA, event({ startsAt: env().clock.now().toISOString() })),
    ).rejects.toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  test('cada invitado responde y puede cambiar; quien organiza no responde', async () => {
    await followers();
    const { id } = await social().events.create(MARTA, event({ pot: false }));
    expect(await social().events.reply(LAIA, id, 'voy')).toMatchObject({
      answer: 'voy',
      hosting: false,
      pot: null,
    });
    await social().events.reply(LAIA, id, 'no-voy');
    const seen = await social().events.get(MARTA, id);
    expect(seen.guests.find((g) => g.profile.accountId === LAIA)?.answer).toBe('no-voy');
    expect(seen.guests.find((g) => g.profile.accountId === JORDI)?.answer).toBeNull();
    await expect(social().events.reply(MARTA, id, 'voy')).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    await expect(social().events.reply(AINA, id, 'voy')).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  test('el bote suma lo de cada cual y un pago repetido no cuenta dos veces', async () => {
    await followers();
    const { id } = await social().events.create(MARTA, event());
    expect(await social().events.potTarget(LAIA, id)).toEqual({
      hostId: MARTA,
      title: 'Calçotada',
    });
    const payment = { id: '01900000-0000-7000-8000-0000000000a1', amountCents: 1500 };
    await social().events.recordContribution(LAIA, id, payment);
    await social().events.recordContribution(LAIA, id, payment);
    await social().events.recordContribution(JORDI, id, {
      id: '01900000-0000-7000-8000-0000000000a2',
      amountCents: 1000,
    });
    expect((await social().events.get(LAIA, id)).pot).toEqual({
      totalCents: 2500,
      mineCents: 1500,
    });
    expect((await social().events.get(MARTA, id)).pot).toEqual({ totalCents: 2500, mineCents: 0 });
    // Quien organiza no se paga a sí misma, y quien no está invitado no aporta.
    await expect(social().events.potTarget(MARTA, id)).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(social().events.potTarget(AINA, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  test('quien puso dinero sin decir si iba se entera de la cancelación, y si se va queda el total', async () => {
    await followers();
    const { id } = await social().events.create(MARTA, event());
    const payment = { id: '01900000-0000-7000-8000-0000000000f1', amountCents: 1500 };
    await social().events.recordContribution(LAIA, id, payment);
    await social().events.cancel(MARTA, id);
    const kinds = async (accountId: string) =>
      (await social().center.notices!({ accountId, sessionId: 's' })).map((n) => n.kind);
    expect(await kinds(LAIA)).toEqual(['social.eventCancelled']);
    expect(await kinds(JORDI)).toEqual([]);

    const copy = await social().exportAccount(MARTA);
    expect(copy.eventGuests!.map((g) => g.accountId).sort()).toEqual([LAIA, JORDI].sort());
    await social().purgeAccount(LAIA);
    expect((await social().events.get(MARTA, id)).pot?.totalCents).toBe(1500);
  });

  test('sin bote, cancelado o ya empezado no admite aportaciones ni respuestas', async () => {
    await followers();
    const noPot = await social().events.create(MARTA, event({ pot: false }));
    await expect(social().events.potTarget(LAIA, noPot.id)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    const { id } = await social().events.create(MARTA, event());
    await expect(social().events.cancel(LAIA, id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await social().events.cancel(MARTA, id);
    expect((await social().events.get(LAIA, id)).cancelled).toBe(true);
    await expect(social().events.reply(LAIA, id, 'voy')).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    // Con bote y sin cancelar: lo que lo cierra es que ya ha pasado.
    const past = await social().events.create(MARTA, event());
    expect(await social().events.potTarget(LAIA, past.id)).toMatchObject({ hostId: MARTA });
    later(72 * HOUR);
    await expect(social().events.potTarget(LAIA, past.id)).rejects.toMatchObject({
      code: 'CONFLICT',
    });
    expect(await social().events.upcoming(MARTA)).toEqual([]);
  });

  test('si se cancela, se avisa durante una semana a quien iba', async () => {
    await followers();
    const { id } = await social().events.create(MARTA, event());
    await social().events.reply(LAIA, id, 'voy');
    const kinds = async (accountId: string) =>
      (await social().center.notices!({ accountId, sessionId: '' })).map((n) => n.kind);
    expect(await kinds(JORDI)).toContain('social.event');
    await social().events.cancel(MARTA, id);
    expect(await kinds(LAIA)).toContain('social.eventCancelled');
    expect(await kinds(JORDI)).not.toContain('social.eventCancelled');
    later(8 * 24 * HOUR);
    expect(await kinds(LAIA)).not.toContain('social.eventCancelled');
  });

  test('un bloqueo quita la invitación y la baja borra eventos e invitaciones', async () => {
    await followers();
    const { id } = await social().events.create(MARTA, event());
    await social().onBlocked(MARTA, JORDI);
    await expect(social().events.get(JORDI, id)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(await social().exportAccount(LAIA)).toMatchObject({
      eventInvitations: [{ eventId: id }],
    });
    await social().purgeAccount(LAIA);
    expect((await social().events.get(MARTA, id)).guests).toEqual([]);
    await social().purgeAccount(MARTA);
    expect(await social().events.upcoming(JORDI)).toEqual([]);
  });
});
