import type { PublicProfile, SocialEvent } from '@lumen/contracts';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { TEST_ACCOUNT, mockServer, routes, signedIn } from '@/testing/router';

const id = (tail: string) => `01900000-0000-7000-8000-0000000${tail}`;
const person = (tail: string, username: string, displayName: string): PublicProfile => ({
  accountId: id(tail),
  username,
  displayName,
  verified: true,
});
const MARTA = person('0e001', 'martasoler', 'Marta Soler');
const LAIA = person('0e002', 'laiagiro', 'Laia Giró');
const event = (change: Partial<SocialEvent> = {}): SocialEvent => ({
  id: id('0e0a1'),
  title: 'Calçotada',
  place: 'Masia de Valls',
  startsAt: '2099-02-07T13:00:00.000Z',
  description: 'Traed babero.',
  host: MARTA,
  hosting: false,
  answer: null,
  guests: [{ profile: LAIA, answer: null }],
  cancelled: false,
  pot: { totalCents: 1500, mineCents: 0 },
  ...change,
});
const EVENT_PATH = `/v1/social/events/${event().id}`;

beforeEach(() => signedIn());

describe('Eventos con invitados y bote común (SOC-22)', () => {
  test('la lista enseña cada evento con su estado y sin eventos invita a crear uno', async () => {
    mockServer({
      '/v1/social/events': [
        { events: [event(), event({ id: id('0e0a2'), title: 'Cena de verano', hosting: true })] },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/social/eventos' });
    expect(await screen.findByText('Calçotada')).toBeTruthy();
    expect(screen.getByText('Sin responder')).toBeTruthy();
    expect(screen.getByText('Organizas')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Crear evento' })).toBeTruthy();
  });

  test('quien está invitado responde y pone dinero en el bote por la hoja de pago', async () => {
    const calls = mockServer({
      [EVENT_PATH]: [event()],
      [`${EVENT_PATH}/reply`]: [event({ answer: 'voy' })],
      [`${EVENT_PATH}/contributions`]: [
        event({ answer: 'voy', pot: { totalCents: 2700, mineCents: 1200 } }),
      ],
    });
    await renderRouter(routes(), { initialUrl: `/social/eventos/${event().id}` });
    expect(await screen.findByText('Masia de Valls')).toBeTruthy();
    expect(screen.getByText(/^15,00\s€$/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Voy' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path.endsWith('/reply'))?.body).toEqual({ answer: 'voy' }),
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Poner dinero' }));
    await fireEvent.changeText(await screen.findByLabelText('Importe (€)'), '12');
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    // Nada se cobra hasta confirmar en la hoja de pago, que dice a quién va.
    expect(calls.some((c) => c.path.endsWith('/contributions'))).toBe(false);
    expect(await screen.findByText('Poner en el bote')).toBeTruthy();
    expect(screen.getAllByText('Marta Soler').length).toBeGreaterThan(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar pago' }));
    expect(await screen.findByText(/^27,00\s€$/)).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/contributions'))?.body).toEqual({
      amountCents: 1200,
      idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
  });

  test('quien está invitado lo denuncia o se lo quita de encima', async () => {
    const calls = mockServer({ [EVENT_PATH]: [event()] });
    await renderRouter(routes(), { initialUrl: `/social/eventos/${event().id}` });
    expect(await screen.findByRole('button', { name: 'Denunciar evento' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Quitar de mis eventos' }));
    const buttons = await screen.findAllByRole('button', { name: 'Quitar de mis eventos' });
    await fireEvent.press(buttons.at(-1)!);
    await waitFor(() =>
      expect(calls.some((c) => c.path === `${EVENT_PATH}/invitation`)).toBe(true),
    );
  });

  test('ya empezado, se ve pero no se puede responder ni poner dinero', async () => {
    mockServer({ [EVENT_PATH]: [event({ startsAt: '2026-01-06T13:00:00.000Z' })] });
    await renderRouter(routes(), { initialUrl: `/social/eventos/${event().id}` });
    expect(await screen.findByText(/^El evento ya ha empezado/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Voy' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Poner dinero' })).toBeNull();
  });

  test('quien organiza ve lo reunido, no puede aportar y cancelar pide confirmación', async () => {
    const calls = mockServer({ [EVENT_PATH]: [event({ hosting: true }), null] });
    await renderRouter(routes(), { initialUrl: `/social/eventos/${event().id}` });
    expect(
      await screen.findByText('El dinero llega a tu cuenta de Banco según lo ponen.'),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Poner dinero' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Voy' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancelar evento' }));
    const toEvent = () => calls.filter((c) => c.path === EVENT_PATH);
    expect(toEvent()).toHaveLength(1);
    await fireEvent.press(
      (await screen.findAllByRole('button', { name: 'Cancelar evento' })).at(-1)!,
    );
    await waitFor(() => expect(toEvent()).toHaveLength(2));
  });

  test('quien organiza invita a más gente, sin ofrecer a quien ya está', async () => {
    const JORDI = person('0e003', 'jordimas', 'Jordi Mas');
    const row = (p: PublicProfile) => ({ ...p, photo: null, following: 'none', private: false });
    const calls = mockServer({
      [EVENT_PATH]: [event({ hosting: true })],
      [`/v1/social/profiles/${TEST_ACCOUNT.id}/followers`]: [
        { people: [row(LAIA), row(JORDI)], next: null },
      ],
      [`${EVENT_PATH}/guests`]: [
        event({
          hosting: true,
          guests: [
            { profile: LAIA, answer: null },
            { profile: JORDI, answer: null },
          ],
        }),
      ],
    });
    await renderRouter(routes(), { initialUrl: `/social/eventos/${event().id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Invitar a más gente' }));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Jordi Mas', selected: false }),
    );
    expect(screen.queryByRole('button', { name: 'Laia Giró', selected: false })).toBeNull();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Invitar a más gente' }).at(-1)!);
    await waitFor(() =>
      expect(calls.find((c) => c.path.endsWith('/guests'))?.body).toEqual({
        guests: [JORDI.accountId],
      }),
    );
    expect(await screen.findByText('Jordi Mas')).toBeTruthy();
  });

  test('crear exige nombre, lugar, fecha e invitados, y envía la fecha completa', async () => {
    const calls = mockServer({
      [`/v1/social/profiles/${TEST_ACCOUNT.id}/followers`]: [
        { people: [{ ...LAIA, photo: null, following: 'none', private: false }], next: null },
      ],
      '/v1/social/events': [event({ hosting: true })],
      [EVENT_PATH]: [event({ hosting: true })],
    });
    await renderRouter(routes(), { initialUrl: '/social/eventos/nuevo' });
    await fireEvent.changeText(await screen.findByLabelText('Nombre del evento'), 'Calçotada');
    await fireEvent.changeText(screen.getByLabelText('Lugar'), 'Masia de Valls');
    await fireEvent.changeText(screen.getByLabelText('Día'), '06022027');
    await fireEvent.changeText(screen.getByLabelText('Hora'), '1400');
    // Sin invitados no se envía.
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    expect(calls.some((c) => c.body)).toBe(false);
    await fireEvent.press(await screen.findByRole('button', { name: 'Laia Giró' }));
    await fireEvent.press(screen.getByRole('switch', { name: 'Bote común' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(calls.some((c) => c.body)).toBe(true));
    expect(calls.find((c) => c.body)?.body).toMatchObject({
      title: 'Calçotada',
      place: 'Masia de Valls',
      startsAt: new Date('2027-02-06T14:00:00').toISOString(),
      guests: [LAIA.accountId],
      pot: true,
    });
  });

  test.each([
    ['31022099', 'Ese día o esa hora no existen.'],
    ['01012020', 'Tiene que ser más adelante: esa hora ya ha pasado.'],
  ])('una fecha que no vale (%s) se dice junto al campo', async (day, message) => {
    mockServer({});
    await renderRouter(routes(), { initialUrl: '/social/eventos/nuevo' });
    await fireEvent.changeText(await screen.findByLabelText('Día'), day);
    await fireEvent.changeText(screen.getByLabelText('Hora'), '1400');
    expect(await screen.findByText(message)).toBeTruthy();
  });
});
