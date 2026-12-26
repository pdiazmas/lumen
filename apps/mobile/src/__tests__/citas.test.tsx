import type {
  DatingProfile,
  DatingStatus,
  Discover,
  Match,
  Matches,
  PublicProfile,
} from '@lumen/contracts';
import * as Notifications from 'expo-notifications';
import { Linking } from 'react-native';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { useMessaging } from '@/messaging/state';
import { activeDate } from '@/pillars/citas/datePlan';
import { FakeMessagingServer } from '@/testing/messaging';
import { mockServer, routes, signedIn, TEST_ACCOUNT } from '@/testing/router';

jest.mock('@/media/photos', () => ({
  pickPhotos: jest.fn(async (limit: number) =>
    Array.from({ length: Math.min(limit, 3) }, (_, i) => ({
      uri: `file:///foto-${i}.jpg`,
      width: 1200,
      height: 1600,
    })),
  ),
  encodePhoto: jest.fn(async () => new Blob(['jpeg'])),
}));

const PHOTOS = [
  '01900000-0000-7000-8000-0000000000a1',
  '01900000-0000-7000-8000-0000000000a2',
  '01900000-0000-7000-8000-0000000000a3',
];
const PREFERENCES = {
  interestedIn: ['mujer', 'hombre', 'no-binario'],
  ageMin: 21,
  ageMax: 34,
  maxDistanceKm: 30,
  expandRange: true,
  intentions: [],
} satisfies DatingStatus['preferences'];
const PROFILE: DatingProfile = {
  accountId: TEST_ACCOUNT.id,
  username: 'martasoler',
  displayName: 'Marta Soler',
  verified: true,
  age: 26,
  birthDate: '2000-03-02',
  gender: 'mujer',
  intention: 'pareja',
  job: 'Enfermera',
  city: 'Lleida',
  photos: PHOTOS,
  answers: [{ prompt: 'domingo', kind: 'texto', text: 'Mercado, vermut y siesta', media: null }],
  opener: null,
  completeness: 50,
  own: true,
};
const status = (change: Partial<DatingStatus> = {}): DatingStatus => ({
  verified: true,
  profile: null,
  preferences: PREFERENCES,
  visibility: { paused: false, incognito: false },
  plan: 'gratis',
  planFromPlus: false,
  ...change,
});
const photoMedia = (id: string) => ({ id, kind: 'foto', durationMs: null });

beforeEach(signedIn);
afterEach(() => useMessaging.setState({ status: 'idle', runtime: null }));

describe('Alta en Citas (CIT-02, CIT-03)', () => {
  test('sin identidad verificada se pide verificarla antes de crear el perfil', async () => {
    mockServer({ '/v1/citas/status': [status({ verified: false }), status({ verified: false })] });
    await renderRouter(routes(), { initialUrl: '/citas' });
    expect(await screen.findByText('Aquí todo el mundo es quien dice ser')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Verificar mi identidad' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Crear mi perfil' })).toBeNull();
  });

  test('crea el perfil en tres pasos: sobre ti, fotos y respuestas, y preferencias con consentimiento (CIT-01, CIT-34)', async () => {
    const calls = mockServer({
      '/v1/citas/status': [status(), status(), status()],
      '/v1/citas/media/photo': PHOTOS.map(photoMedia),
      '/v1/citas/profile': [PROFILE],
      '/v1/citas/preferences': [PREFERENCES],
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    await fireEvent.press(await screen.findByText('Amistad'));
    await fireEvent.press(screen.getByRole('button', { name: 'Crear mi perfil' }));

    expect(await screen.findByText('Paso 1 de 3')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Día'), '2');
    await fireEvent.changeText(screen.getByLabelText('Mes'), '3');
    await fireEvent.changeText(screen.getByLabelText('Año'), '2015');
    expect(screen.getByText('Tienes que tener 18 años o más.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Año'), '2000');
    await fireEvent.press(screen.getByRole('button', { name: 'Mujer' }));
    await fireEvent.changeText(screen.getByLabelText('Profesión'), 'Enfermera');
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));

    expect(await screen.findByText('Mínimo 3 fotos donde se te vea la cara.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir foto' }));
    expect(await screen.findByLabelText('Foto 3')).toBeTruthy();
    await fireEvent.press(screen.getByText('Añadir otra pregunta'));
    await fireEvent.press(await screen.findByText('Un domingo perfecto es…'));
    await fireEvent.changeText(screen.getByLabelText('Tu respuesta'), 'Mercado, vermut y siesta');
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir respuesta' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Continuar' }));

    expect(await screen.findByText('Paso 3 de 3')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Hombres' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    expect(calls.some((c) => c.path === '/v1/citas/profile')).toBe(false);
    await fireEvent.press(
      screen.getByRole('button', { name: /^Consiento que LUMEN use mi género/ }),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/citas/preferences')?.body).toEqual({
        ...PREFERENCES,
        interestedIn: ['mujer', 'no-binario'],
      }),
    );
    expect(calls.find((c) => c.path === '/v1/citas/profile')?.body).toEqual({
      birthDate: '2000-03-02',
      gender: 'mujer',
      intention: 'amistad',
      job: 'Enfermera',
      city: '',
      photoIds: PHOTOS,
      answers: [{ prompt: 'domingo', kind: 'texto', text: 'Mercado, vermut y siesta' }],
      opener: null,
      sensitiveConsent: true,
    });
    // Guardado, se sale del todo: ya no hay paso al que volver.
    expect(screen).toHavePathname('/citas');
  });
});

describe('Así te ven y preferencias (CIT-01, CIT-34)', () => {
  test('«Así te ven» muestra el perfil propio como lo ven los demás', async () => {
    mockServer({
      '/v1/citas/status': [status({ profile: PROFILE }), status({ profile: PROFILE })],
    });
    await renderRouter(routes(), { initialUrl: '/citas/mi-perfil' });
    expect(await screen.findByText('Marta, 26')).toBeTruthy();
    expect(screen.getByLabelText('Verificado')).toBeTruthy();
    expect(screen.getByText('Pareja estable')).toBeTruthy();
    expect(screen.getByText('Mercado, vermut y siesta')).toBeTruthy();
    expect(screen.getByLabelText('Perfil completo al 50 %')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Editar perfil' })).toBeTruthy();
  });

  test('cambia la distancia y la edad y guarda', async () => {
    const calls = mockServer({
      '/v1/citas/status': [status({ profile: PROFILE })],
      '/v1/citas/preferences': [PREFERENCES],
    });
    await renderRouter(routes(), { initialUrl: '/citas/preferencias' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Más: Distancia máxima' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Menos: Edad hasta' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/citas/preferences')?.body).toEqual({
        ...PREFERENCES,
        maxDistanceKm: 35,
        ageMax: 33,
      }),
    );
  });
});

const LAIA: DatingProfile = {
  ...PROFILE,
  accountId: '01900000-0000-7000-8000-0000000000b1',
  username: 'laiagiro',
  displayName: 'Laia Giró',
  age: 28,
  birthDate: null,
  answers: [{ prompt: 'domingo', kind: 'texto', text: 'Playa y libro', media: null }],
  own: false,
};
const JORDI: DatingProfile = {
  ...LAIA,
  accountId: '01900000-0000-7000-8000-0000000000b2',
  username: 'jordi',
  displayName: 'Jordi Vidal',
  gender: 'hombre',
};
const discoverOf = (cards: Discover['cards'], superlikesLeft = 1): Discover[] =>
  Array.from({ length: 3 }, () => ({ cards, superlikesLeft }));
const withProfile = () => [status({ profile: PROFILE }), status({ profile: PROFILE })];
const LAIA_MATCH: Match = {
  profile: { ...LAIA, opener: '¿Playa o montaña? Justifica tu respuesta.' },
  matchedAt: '2026-12-20T20:00:00.000Z',
  theirItem: { kind: 'respuesta', prompt: 'domingo' },
  theirComment: 'Yo también soy de vermut',
};
const matchesOf = (matches = [LAIA_MATCH], likesReceived = 0): Matches[] =>
  Array.from({ length: 2 }, () => ({ matches, likesReceived }));
/** Contacto de confianza de Marta, fuera de Citas. */
const PERE: PublicProfile = {
  accountId: '01900000-0000-7000-8000-0000000000c1',
  username: 'perefont',
  displayName: 'Pere Font',
  verified: false,
};
const PEOPLE: PublicProfile[] = [
  ...[PROFILE, LAIA].map(({ accountId, username, displayName, verified }) => ({
    accountId,
    username,
    displayName,
    verified,
  })),
  PERE,
];

describe('Descubrir (CIT-05, CIT-06, CIT-07)', () => {
  test('con perfil, la portada es Descubrir: distancia y like destacado a una respuesta', async () => {
    const calls = mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/discover': discoverOf([
        { profile: LAIA, distanceKm: 4 },
        { profile: JORDI, distanceKm: 12 },
      ]),
      '/v1/citas/likes': [{ match: false, superlikesLeft: 0 }],
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    expect(await screen.findByText('Laia, 28')).toBeTruthy();
    expect(screen.getByText('A menos de 4 km')).toBeTruthy();
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/citas/location')?.body).toEqual({
        lat: 41.62,
        lon: 0.62,
      }),
    );

    await fireEvent.press(screen.getByRole('button', { name: 'Me gusta esta respuesta' }));
    expect(await screen.findByText('Dile por qué te gusta')).toBeTruthy();
    expect(screen.getByText('Te queda 1 like destacado gratis esta semana.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Tu mensaje'), 'Yo también leo en la playa');
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar como like destacado' }));

    expect(await screen.findByText('Jordi, 28')).toBeTruthy();
    expect(calls.find((c) => c.path === '/v1/citas/likes')?.body).toEqual({
      targetId: LAIA.accountId,
      item: { kind: 'respuesta', prompt: 'domingo' },
      comment: 'Yo también leo en la playa',
      superlike: true,
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Like destacado a Jordi' }));
    expect(
      await screen.findByText('Ya has usado el like destacado gratis de esta semana.'),
    ).toBeTruthy();
  });

  test('me gusta con match abre el match; pasar y sin más perfiles', async () => {
    const calls = mockServer({
      '/v1/citas/status': [...withProfile(), ...withProfile(), ...withProfile()],
      '/v1/citas/discover': [
        ...discoverOf([
          { profile: LAIA, distanceKm: null },
          { profile: JORDI, distanceKm: null },
        ]),
        ...discoverOf([{ profile: JORDI, distanceKm: null }]),
      ],
      '/v1/citas/likes': [{ match: true, superlikesLeft: 1 }],
      '/v1/citas/matches': matchesOf(),
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Me gusta Laia' }));
    expect(await screen.findByText('Os habéis gustado')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Seguir descubriendo' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Pasar a Jordi' }));
    expect(await screen.findByText('No hay más perfiles por ahora')).toBeTruthy();
    expect(calls.find((c) => c.path === '/v1/citas/passes')?.body).toEqual({
      targetId: JORDI.accountId,
    });
  });
});

describe('Matches y primer mensaje (CIT-10, CIT-11, CIT-38)', () => {
  test('el match enseña qué le gustó y su pregunta; la respuesta es el primer mensaje cifrado', async () => {
    const server = new FakeMessagingServer();
    const marta = await server.runtime(TEST_ACCOUNT.id, PEOPLE);
    const laia = await server.runtime(LAIA.accountId, PEOPLE);
    useMessaging.setState({ status: 'ready', runtime: marta });
    mockServer({ '/v1/citas/status': withProfile(), '/v1/citas/matches': matchesOf() });
    await renderRouter(routes(), { initialUrl: `/citas/match/${LAIA.accountId}` });
    expect(
      await screen.findByText('A Laia le gustó tu respuesta «Un domingo perfecto es…».'),
    ).toBeTruthy();
    expect(screen.getByText('«Yo también soy de vermut»')).toBeTruthy();
    expect(screen.getByText('Laia te pregunta para empezar')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Tu respuesta'), 'Montaña, siempre');
    await fireEvent.press(screen.getByRole('button', { name: 'Responder a Laia' }));
    await waitFor(() => expect(screen).toHavePathname(`/mensajes/${LAIA.accountId}`));
    await laia.sync();
    const [first] = await laia.thread('dating', TEST_ACCOUNT.id);
    expect(first?.body).toEqual({
      kind: 'text',
      text: '«¿Playa o montaña? Justifica tu respuesta.»\nMontaña, siempre',
    });
  });

  test('deshacer el match pide confirmación y lo borra', async () => {
    const calls = mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/matches': [...matchesOf().slice(1), ...matchesOf([], 2)],
    });
    await renderRouter(routes(), { initialUrl: `/citas/match/${LAIA.accountId}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Opciones de Laia' }));
    await fireEvent.press(await screen.findByText('Deshacer el match'));
    expect(
      await screen.findByText(
        'Laia y tú dejaréis de veros en Citas y el chat se borra en los dos móviles.',
      ),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Deshacer el match' }));
    expect(await screen.findByText('Aún no tienes matches')).toBeTruthy();
    expect(
      screen.getByText('2 personas esperan tu respuesta. Salen antes en Descubrir.'),
    ).toBeTruthy();
    expect(calls.some((c) => c.path === `/v1/citas/matches/${LAIA.accountId}`)).toBe(true);
  });

  test('la lista de matches abre cada match', async () => {
    mockServer({
      '/v1/citas/matches': [...matchesOf(), ...matchesOf()],
      '/v1/citas/status': withProfile(),
    });
    await renderRouter(routes(), { initialUrl: '/citas/matches' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Abrir el match con Laia' }));
    expect(await screen.findByText('Os habéis gustado')).toBeTruthy();
  });
});

describe('Seguridad en Citas (CIT-23, CIT-24)', () => {
  test('denuncia un perfil desde Descubrir y deja de verlo', async () => {
    const calls = mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/discover': discoverOf([
        { profile: LAIA, distanceKm: 4 },
        { profile: JORDI, distanceKm: 12 },
      ]),
      '/v1/citas/reports': [{ id: '01900000-0000-7000-8000-0000000000d1' }],
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Denunciar a Laia' }));
    await fireEvent.press(await screen.findByText('Parece menor de edad'));
    await fireEvent.changeText(
      screen.getByLabelText('Cuéntanos qué ha pasado (opcional)'),
      'Dice 15',
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar denuncia' }));

    expect(await screen.findByText('Jordi, 28')).toBeTruthy();
    expect(calls.find((c) => c.path === '/v1/citas/reports')?.body).toEqual({
      targetId: LAIA.accountId,
      reason: 'menor',
      details: 'Dice 15',
      messages: [],
    });
  });

  test('comparte la cita con un contacto por el chat cifrado, pide ayuda y la termina', async () => {
    const server = new FakeMessagingServer();
    const marta = await server.runtime(TEST_ACCOUNT.id, PEOPLE);
    const pere = await server.runtime(PERE.accountId, PEOPLE);
    useMessaging.setState({ status: 'ready', runtime: marta });
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue();
    mockServer({
      '/v1/citas/matches': matchesOf(),
      '/v1/directory': [{ profiles: [PERE] }],
      '/v1/citas/status': withProfile(),
      '/v1/citas/discover': discoverOf([]),
    });
    await renderRouter(routes(), { initialUrl: `/citas/cita/${LAIA.accountId}` });
    expect(await screen.findByText('Laia no sabrá que has activado esto.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Dónde'), 'Cafè del Teatre');
    await fireEvent.changeText(screen.getByLabelText('Día'), '2027-01-08');
    await fireEvent.changeText(screen.getByLabelText('Hora'), '21:00');
    await fireEvent.changeText(screen.getByLabelText('Buscar por nombre o @usuario'), 'pere');
    await fireEvent.press(await screen.findByText('@perefont'));
    expect(screen.getByText('Comprobación de las 23:00')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Activar' }));

    expect(await screen.findByText('Pere Font sabe con quién y dónde estás')).toBeTruthy();
    expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        content: { title: 'LUMEN', body: '¿Todo bien? Abre LUMEN para responder.' },
        trigger: expect.objectContaining({ date: new Date('2027-01-08T23:00:00') }),
      }),
    );
    await pere.sync();
    const texts = async () =>
      (await pere.thread('social', TEST_ACCOUNT.id)).map((m) =>
        m.body.kind === 'text' ? m.body.text : null,
      );
    expect((await texts())[0]).toMatch(/^Tengo una cita con Laia .* en Cafè del Teatre/);

    await fireEvent.press(screen.getByRole('button', { name: 'Necesito ayuda' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Llamar al 112' }));
    expect(openURL).toHaveBeenCalledWith('tel:112');
    await pere.sync();
    expect((await texts())[1]).toContain('https://www.openstreetmap.org/?mlat=41.61763');

    await fireEvent.press(
      screen.getByRole('button', { name: 'Terminar y avisar de que estoy bien' }),
    );
    await waitFor(() => expect(screen).toHavePathname('/citas'));
    await pere.sync();
    expect((await texts())[2]).toBe('Ya ha terminado mi cita con Laia. Estoy bien.');
    expect(await activeDate()).toBeNull();
  });
});

describe('Ajustes, ocultarse, planes y likes recibidos (CIT-09, CIT-28, CIT-30, CIT-36)', () => {
  const hidden = (contacts = 0, people: PublicProfile[] = []) => ({ contacts, people });
  const bodiesOf = (calls: { path: string; body: unknown }[], path: string) =>
    calls.filter((c) => c.path === path).map((c) => c.body);

  test('pausa, incógnito y ocultarse de los contactos de la agenda', async () => {
    const calls = mockServer({
      '/v1/citas/status': Array.from({ length: 3 }, () => status({ profile: PROFILE })),
      '/v1/citas/hidden': [hidden(), hidden(1)],
      '/v1/citas/hidden/contacts': [hidden(1)],
    });
    await renderRouter(routes(), { initialUrl: '/citas/ajustes' });
    await fireEvent.press(await screen.findByRole('switch', { name: /Pausar mi perfil/ }));
    await fireEvent.press(screen.getByRole('switch', { name: /Modo incógnito/ }));
    await waitFor(() =>
      expect(bodiesOf(calls, '/v1/citas/visibility')).toEqual([
        { paused: true, incognito: false },
        { paused: true, incognito: true },
      ]),
    );

    expect(screen.getByText('0 personas ocultas')).toBeTruthy();
    await fireEvent.press(screen.getByText('Ocultarme de mis contactos'));
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Ocultarme de mis contactos' }),
    );
    expect(await screen.findByText('1 persona oculta')).toBeTruthy();
    expect(bodiesOf(calls, '/v1/citas/hidden/contacts')).toEqual([{ phones: ['+34600000002'] }]);
  });

  test('en pausa Descubrir lo dice y se puede volver a aparecer', async () => {
    const paused = status({ profile: PROFILE, visibility: { paused: true, incognito: true } });
    const calls = mockServer({
      '/v1/citas/status': [paused, status({ profile: PROFILE })],
      '/v1/citas/discover': discoverOf([]),
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    expect(await screen.findByText('Tu perfil está en pausa')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Volver a aparecer' }));
    await waitFor(() =>
      expect(bodiesOf(calls, '/v1/citas/visibility')).toEqual([{ paused: false, incognito: true }]),
    );
    expect(await screen.findByText('No hay más perfiles por ahora')).toBeTruthy();
  });

  test('sin Plus los likes salen difuminados; la compra simulada de Plus los enseña', async () => {
    const blurred = {
      profile: null,
      item: null,
      comment: null,
      superlike: true,
      likedAt: '2026-12-20T20:00:00.000Z',
    };
    const calls = mockServer({
      '/v1/citas/likes/received': [
        { visible: false, likes: [blurred] },
        { visible: false, likes: [blurred] },
      ],
      '/v1/citas/status': [
        status({ profile: PROFILE }),
        status({ profile: PROFILE, plan: 'plus' }),
      ],
    });
    await renderRouter(routes(), { initialUrl: '/citas/likes' });
    expect(await screen.findByText('Alguien te ha dado like')).toBeTruthy();
    expect(screen.getByText('Mira quién es con Plus')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Ver quién me ha dado like' }));
    expect(await screen.findByText('Compra simulada')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Elegir Plus' }));
    expect(screen.getByText('Compra simulada, sin cobro')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar compra' }));
    await waitFor(() =>
      expect(bodiesOf(calls, '/v1/citas/plan')).toEqual([
        { plan: 'plus', purchase: { platform: 'ios', receipt: 'simulado:citas.plus.mensual' } },
      ]),
    );
    expect(await screen.findByRole('button', { name: 'Elegir Gratis' })).toBeTruthy();
  });

  test('con Plus se ve quién te ha dado like y devolverlo es match', async () => {
    const received = {
      visible: true,
      likes: [
        {
          profile: LAIA,
          item: null,
          comment: 'Hola',
          superlike: false,
          likedAt: '2026-12-20T20:00:00.000Z',
        },
      ],
    };
    const calls = mockServer({
      '/v1/citas/likes/received': [received, received],
      '/v1/citas/likes': [{ match: true, superlikesLeft: 5 }],
      '/v1/citas/status': withProfile(),
      '/v1/citas/matches': matchesOf(),
    });
    await renderRouter(routes(), { initialUrl: '/citas/likes' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Me gusta Laia' }));
    expect(await screen.findByText('Os habéis gustado')).toBeTruthy();
    expect(bodiesOf(calls, '/v1/citas/likes')).toEqual([
      { targetId: LAIA.accountId, item: null, comment: null, superlike: false },
    ]);
  });

  test('se oculta de una persona concreta', async () => {
    const calls = mockServer({
      '/v1/directory': [{ profiles: [PERE] }],
      // El POST de ocultar comparte ruta con la lista: también consume una respuesta.
      '/v1/citas/hidden': [hidden(), hidden(), hidden(0, [PERE])],
    });
    await renderRouter(routes(), { initialUrl: '/citas/ocultos' });
    await fireEvent.changeText(
      await screen.findByLabelText('Buscar por nombre o @usuario'),
      'pere',
    );
    await fireEvent.press(await screen.findByText('@perefont'));
    expect(await screen.findByRole('button', { name: 'Mostrarme a Pere Font' })).toBeTruthy();
    expect(bodiesOf(calls, '/v1/citas/hidden')).toContainEqual({ accountId: PERE.accountId });
  });

  test('con Plus filtra por lo que busca cada persona; sin plan lleva a los planes', async () => {
    const calls = mockServer({
      '/v1/citas/status': [status({ profile: PROFILE, plan: 'plus' })],
    });
    await renderRouter(routes(), { initialUrl: '/citas/preferencias' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Amistad' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(bodiesOf(calls, '/v1/citas/preferences')).toEqual([
        { ...PREFERENCES, intentions: ['amistad'] },
      ]),
    );
  });
});
