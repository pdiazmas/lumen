import type {
  MatchIds,
  DatingProfile,
  DatingStatus,
  Discover,
  DiscoverCard,
  Match,
  Matches,
  PublicProfile,
} from '@lumen/contracts';
import { DATING_CONSENT_VERSION } from '@lumen/contracts';
import { ThemeProvider } from '@lumen/ui';
import * as Location from 'expo-location';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { AppState, Linking } from 'react-native';
import { compileWith } from '@/testing/pillars';
import { act, fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { render } from '@testing-library/react-native';
import { ReportSheet } from '@/features/messaging/ReportSheet';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging } from '@/messaging/state';
import { useSession } from '@/state/session';
import { citasApi } from '@/pillars/citas/api';
import { chatRules, forgetMatch, loadMatchIds } from '@/pillars/citas/chatRules';
import { activeDate, endDate, lastContact, startDate } from '@/pillars/citas/datePlan';
import { DATE_CHECK_ID } from '@/shell/comeBack';
import { dayFromToday } from '@/shell/calendarDay';
import { FakeMessagingServer } from '@/testing/messaging';
import { mockServer, routes, serverFailure, signedIn, TEST_ACCOUNT } from '@/testing/router';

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
/** Pasado este rato, un toque ya cuenta para la persona que acaba de aparecer. */
const settled = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 450)));
const status = (change: Partial<DatingStatus> = {}): DatingStatus => ({
  verified: true,
  profile: null,
  preferences: PREFERENCES,
  visibility: { paused: false, incognito: false },
  located: false,
  plan: 'gratis',
  planFromPlus: false,
  ownPlan: 'gratis' as const,
  former: null,
  restricted: false,
  removedBefore: false,
  consentPending: false,
  ...change,
});
const photoMedia = (id: string) => ({ id, kind: 'foto', durationMs: null });

beforeEach(signedIn);
afterEach(() => useMessaging.setState({ status: 'idle', runtime: null }));

/** Editar el perfil hasta cambiar lo escrito en una de sus respuestas. */
const rewriteSunday = async () => {
  await renderRouter(routes(), { initialUrl: '/citas/perfil' });
  await fireEvent.press(await screen.findByRole('button', { name: 'Continuar' }));
  await fireEvent.press(screen.getByRole('button', { name: /^Un domingo perfecto es/ }));
  await fireEvent.changeText(screen.getByLabelText('Tu respuesta'), 'Montaña');
};

describe('Alta en Citas (CIT-02, CIT-03)', () => {
  test('sin identidad verificada se pide verificarla antes de crear el perfil', async () => {
    mockServer({ '/v1/citas/status': [status({ verified: false }), status({ verified: false })] });
    await renderRouter(routes(), { initialUrl: '/citas' });
    expect(await screen.findByText('Solo personas verificadas y mayores de 18')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Verificar mi identidad' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Crear mi perfil' })).toBeNull();
  });

  test('si el consentimiento ha cambiado, se pide el nuevo antes de seguir (NUC-23)', async () => {
    const calls = mockServer({
      '/v1/citas/status': [
        status({ profile: PROFILE, consentPending: true }),
        status({ profile: PROFILE }),
      ],
      '/v1/citas/consent': [{}],
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    expect(await screen.findByText('Ha cambiado el consentimiento de Citas')).toBeTruthy();
    const next = screen.getByRole('button', { name: 'Continuar' });
    expect(next).toBeDisabled();
    await fireEvent.press(screen.getByRole('button', { name: /^Consiento que LUMEN use/ }));
    await fireEvent.press(next);
    await waitFor(() =>
      expect(screen.queryByText('Ha cambiado el consentimiento de Citas')).toBeNull(),
    );
    expect(calls.find(({ path }) => path === '/v1/citas/consent')!.body).toEqual({
      version: DATING_CONSENT_VERSION,
    });
  });

  test('crea el perfil en tres pasos: sobre ti, fotos y respuestas, y preferencias con consentimiento (CIT-01, CIT-34)', async () => {
    const calls = mockServer({
      '/v1/citas/status': [status(), status(), status()],
      '/v1/citas/media/photo': PHOTOS.map(photoMedia),
      '/v1/citas/profile': [PROFILE],
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Crear mi perfil' }));

    expect(await screen.findByText('Paso 1 de 3')).toBeTruthy();
    await fireEvent.press(screen.getByText('Amistad'));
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
    await fireEvent.press(screen.getByText('Añadir una respuesta'));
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
    // Las preferencias van con el perfil: un corte entre dos peticiones lo enseñaría sin ellas.
    await waitFor(() => expect(calls.some((c) => c.path === '/v1/citas/profile')).toBe(true));
    expect(calls.find((c) => c.path === '/v1/citas/profile')?.body).toEqual({
      preferences: { ...PREFERENCES, interestedIn: ['mujer', 'no-binario'] },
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
    expect(screen.getByLabelText('Identidad verificada')).toBeTruthy();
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
type Card = Pick<DiscoverCard, 'profile' | 'distanceKm'> & Partial<DiscoverCard>;
const discoverOf = (cards: Card[], superlikesLeft = 1): Discover[] =>
  Array.from({ length: 3 }, () => ({
    cards: cards.map((card) => ({ superlike: false, liked: null, far: false, ...card })),
    superlikesLeft,
  }));
const withProfile = () => [status({ profile: PROFILE }), status({ profile: PROFILE })];
const LAIA_MATCH: Match = {
  profile: { ...LAIA, opener: '¿Playa o montaña? Justifica tu respuesta.' },
  matchedAt: new Date(Date.now() - 24 * 3600_000).toISOString(),
  theirItem: { kind: 'respuesta', prompt: 'domingo' },
  theirComment: 'Yo también soy de vermut',
  myItem: null,
  myComment: null,
};
const LAIA_MATCH_PATH = `/v1/citas/matches/${LAIA.accountId}`;
const idsOf = (...accountIds: string[]) => Array.from({ length: 3 }, () => ({ accountIds }));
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

const bodiesOf = (calls: { path: string; body: unknown }[], path: string) =>
  calls.filter((c) => c.path === path).map((c) => c.body);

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

    await fireEvent.press(screen.getByRole('button', { name: /^Me gusta esta respuesta/ }));
    expect(await screen.findByText('Dile por qué te gusta')).toBeTruthy();
    expect(screen.getByText('Te queda 1 like destacado.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Tu mensaje'), 'Yo también leo en la playa');
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar like destacado' }));

    expect(await screen.findByText('Jordi, 28')).toBeTruthy();
    expect(calls.find((c) => c.path === '/v1/citas/likes')?.body).toEqual({
      targetId: LAIA.accountId,
      item: { kind: 'respuesta', prompt: 'domingo' },
      comment: 'Yo también leo en la playa',
      superlike: true,
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Like destacado a Jordi' }));
    expect(await screen.findByText(/^No te quedan likes destacados/)).toBeTruthy();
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
      [LAIA_MATCH_PATH]: [LAIA_MATCH],
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Me gusta Laia' }));
    expect(await screen.findByText('Os habéis gustado')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Seguir descubriendo' }));
    await settled();
    await fireEvent.press(await screen.findByRole('button', { name: 'Descartar a Jordi' }));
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
    mockServer({ '/v1/citas/status': withProfile(), [LAIA_MATCH_PATH]: [LAIA_MATCH] });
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
      // Abrir y deshacer el match comparten ruta.
      [LAIA_MATCH_PATH]: [LAIA_MATCH, null],
      '/v1/citas/matches': matchesOf([], 2),
      '/v1/citas/matches/ids': idsOf(),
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
    expect(screen.getByText(/^2 personas esperan tu respuesta/)).toBeTruthy();
    expect(calls.filter((c) => c.path === LAIA_MATCH_PATH)).toHaveLength(2);
  });

  test('la lista de matches abre cada match', async () => {
    mockServer({
      '/v1/citas/matches': matchesOf(),
      '/v1/citas/matches/ids': idsOf(LAIA.accountId),
      [LAIA_MATCH_PATH]: [LAIA_MATCH],
      '/v1/citas/status': withProfile(),
    });
    await renderRouter(routes(), { initialUrl: '/citas/matches' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Abrir el match con Laia' }));
    expect(await screen.findByText('Os habéis gustado')).toBeTruthy();
  });
});

/** Marta con las reglas de Citas puestas, y Laia, que es su match. */
async function chatWithLaia() {
  const server = new FakeMessagingServer();
  const marta = await server.runtime(TEST_ACCOUNT.id, PEOPLE, { rules: chatRules });
  const laia = await server.runtime(LAIA.accountId, PEOPLE);
  useMessaging.setState({ status: 'ready', runtime: marta });
  return { marta, laia };
}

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
    expect(screen.queryByRole('switch', { name: /Adjuntar/ })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar denuncia' }));
    expect(await screen.findByText('Denuncia enviada')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Entendido' }));

    expect(await screen.findByText('Jordi, 28')).toBeTruthy();
    expect(calls.find((c) => c.path === '/v1/citas/reports')?.body).toEqual({
      targetId: LAIA.accountId,
      reason: 'menor',
      details: 'Dice 15',
      messages: [],
    });
  });

  describe('seguridad en la cita', () => {
    afterEach(async () => {
      const plan = await activeDate();
      if (plan) await endDate(useMessaging.getState().runtime!, plan, null);
      await SecureStore.deleteItemAsync('lumen.citas.contacto');
    });
    /** Marta con match y chat, y Pere como contacto; la cita es mañana a las 21:00. */
    async function dateWith(before?: (marta: MessagingRuntime) => Promise<void>) {
      const server = new FakeMessagingServer();
      const marta = await server.runtime(TEST_ACCOUNT.id, PEOPLE);
      const pere = await server.runtime(PERE.accountId, PEOPLE);
      useMessaging.setState({ status: 'ready', runtime: marta });
      await before?.(marta);
      mockServer({
        [LAIA_MATCH_PATH]: [LAIA_MATCH],
        '/v1/directory': [{ profiles: [PERE] }],
        '/v1/citas/status': withProfile(),
        '/v1/citas/discover': discoverOf([]),
      });
      await renderRouter(routes(), { initialUrl: `/citas/cita/${LAIA.accountId}` });
      expect(await screen.findByText('Laia no sabrá que has activado esto.')).toBeTruthy();
      await fireEvent.changeText(screen.getByLabelText('Dónde'), 'Cafè del Teatre');
      await fireEvent.press(screen.getByRole('button', { name: 'Mañana' }));
      const texts = async () => {
        await pere.sync();
        return (await pere.thread('social', TEST_ACCOUNT.id)).map((m) =>
          m.body.kind === 'text' ? m.body.text : null,
        );
      };
      return { server, marta, pere, texts };
    }
    const activate = async (time = '21:00') => {
      await fireEvent.changeText(screen.getByLabelText('Hora'), time);
      await fireEvent.changeText(screen.getByLabelText('Buscar por nombre o @usuario'), 'pere');
      await fireEvent.press(await screen.findByText('@perefont'));
      await fireEvent.press(screen.getByRole('button', { name: 'Activar' }));
    };
    test('la comparte por el chat cifrado, pide ayuda con la ubicación y la termina', async () => {
      const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue();
      const { texts } = await dateWith();
      await activate('2100');
      expect(await screen.findByText('Se lo hemos enviado a Pere Font')).toBeTruthy();
      expect(screen.getByText(/^Te preguntaremos si todo va bien: .*23:00$/)).toBeTruthy();
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(
        expect.objectContaining({
          content: {
            title: 'LUMEN',
            body: '¿Todo bien? Abre LUMEN para responder.',
            data: { href: '/citas/cita-en-curso' },
          },
          trigger: expect.objectContaining({ date: new Date(`${dayFromToday(1)}T23:00:00`) }),
        }),
      );
      expect((await texts())[0]).toMatch(/^Tengo una cita con Laia .* en Cafè del Teatre/);

      // El 112 está desde el principio, sin haber pedido ayuda antes.
      await fireEvent.press(screen.getByRole('button', { name: 'Llamar al 112' }));
      expect(openURL).toHaveBeenCalledWith('tel:112');
      await fireEvent.press(screen.getByRole('button', { name: 'Necesito ayuda' }));
      expect(await screen.findByText('Mensaje enviado a Pere Font')).toBeTruthy();
      expect(await screen.findByText('También le hemos enviado tu ubicación.')).toBeTruthy();
      const sent = await texts();
      expect(sent[1]).toBe(
        'Necesito ayuda en mi cita con Laia Giró (@laiagiro en LUMEN) en Cafè del Teatre.',
      );
      expect(sent[2]).toContain('https://www.openstreetmap.org/?mlat=41.61763');

      // Ya en la cita: se puede terminar.
      const now = jest
        .spyOn(Date, 'now')
        .mockReturnValue(new Date(`${dayFromToday(1)}T21:30:00`).getTime());
      await fireEvent.press(await screen.findByRole('button', { name: 'Cancelar y avisar' }));
      await waitFor(() => expect(screen).toHavePathname('/citas'));
      expect((await texts())[3]).toMatch(/^He cancelado el aviso de mi cita con Laia/);
      expect(await activeDate()).toBeNull();
      now.mockRestore();
    });

    test('ya empezada se termina diciendo que todo va bien, o sin avisar tras confirmarlo', async () => {
      const { texts } = await dateWith();
      const now = jest
        .spyOn(Date, 'now')
        .mockReturnValue(new Date(`${dayFromToday(0)}T21:30:00`).getTime());
      await fireEvent.press(screen.getByRole('button', { name: 'Hoy' }));
      await activate();
      expect(
        await screen.findByRole('button', { name: 'Terminar y avisar de que estoy bien' }),
      ).toBeTruthy();
      expect(screen.getByText('Cita en curso')).toBeTruthy();
      await fireEvent.press(screen.getByRole('button', { name: 'Terminar sin avisar' }));
      expect(screen.getByText(/Pere Font no recibirá nada/)).toBeTruthy();
      await fireEvent.press(screen.getAllByRole('button', { name: 'Terminar sin avisar' }).at(-1)!);
      await waitFor(() => expect(screen).toHavePathname('/citas'));
      expect(await texts()).toHaveLength(1);
      expect(await activeDate()).toBeNull();
      now.mockRestore();
    });

    test('una segunda cita avisa de que sustituye a la primera y se lo dice a su contacto', async () => {
      const { texts } = await dateWith(jordiAt('2099-01-01T20:00:00.000Z'));
      expect(await screen.findByText('Ya tienes avisada una cita con Jordi')).toBeTruthy();
      await activate();
      await waitFor(async () => expect((await activeDate())?.matchName).toBe('Laia'));
      await waitFor(async () => expect(await texts()).toHaveLength(3));
      const [, shared, cancelled] = await texts();
      expect(shared).toMatch(/^Tengo una cita con Laia/);
      expect(cancelled).toMatch(/^He cancelado el aviso de mi cita con Jordi/);
    });

    const jordiAt = (startsAt: string) => (marta: MessagingRuntime) =>
      startDate(
        marta,
        {
          matchId: JORDI.accountId,
          matchName: 'Jordi',
          contactId: PERE.accountId,
          contactName: 'Pere Font',
          place: 'Bar',
          startsAt,
          checkAt: null,
        },
        { share: 'Con Jordi', check: '' },
      );
    const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3600_000).toISOString();

    test('si a la segunda no se le pide la pregunta, la de la primera tampoco suena (COD-01)', async () => {
      const { texts } = await dateWith(jordiAt('2099-01-01T20:00:00.000Z'));
      jest.mocked(Notifications.cancelScheduledNotificationAsync).mockClear();
      await fireEvent.press(screen.getByRole('switch'));
      await activate();
      await waitFor(async () => expect(await texts()).toHaveLength(3));
      expect((await activeDate())?.checkAt).toBeNull();
      expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(DATE_CHECK_ID);
    });

    test('al terminarla no queda la pregunta programada', async () => {
      const { marta } = await dateWith(jordiAt('2099-01-01T20:00:00.000Z'));
      jest.mocked(Notifications.cancelScheduledNotificationAsync).mockClear();
      await endDate(marta, (await activeDate())!, null);
      expect(Notifications.cancelScheduledNotificationAsync).toHaveBeenCalledWith(DATE_CHECK_ID);
    });

    test('la cita y el contacto son de una cuenta: otra no los ve, y al salir se borran', async () => {
      const { marta } = await dateWith(jordiAt('2099-01-01T20:00:00.000Z'));
      await startDate(marta, (await activeDate())!, { share: 'Otra vez', check: '' }, PERE);
      const { account, tokens } = useSession.getState();
      // Abierta sin conexión aún no se sabe de quién es: no se enseña, pero tampoco se borra.
      useSession.setState({ account: null });
      expect(await activeDate()).toBeNull();
      useSession.setState({ account: { ...account!, id: LAIA.accountId } });
      expect(await lastContact()).toBeNull();
      useSession.setState({ account });
      expect(await activeDate()).toMatchObject({ matchName: 'Jordi' });
      expect(await lastContact()).toMatchObject({ username: 'perefont' });
      await useSession.getState().signOut();
      await waitFor(async () =>
        expect(await SecureStore.getItemAsync('lumen.citas.contacto')).toBeNull(),
      );
      await useSession.getState().signIn(tokens!, account!);
    });

    test('sin GPS manda la última ubicación, y no promete que lo vaya a ver quien nunca ha escrito', async () => {
      const last = { coords: { latitude: 41, longitude: 0 } } as Location.LocationObject;
      jest.mocked(Location.getCurrentPositionAsync).mockRejectedValueOnce(new Error('sin GPS'));
      jest.mocked(Location.getLastKnownPositionAsync).mockResolvedValueOnce(last);
      const { texts } = await dateWith();
      await activate();
      await fireEvent.press(await screen.findByRole('button', { name: 'Necesito ayuda' }));
      expect(await screen.findByText(/^Aún no te ha escrito en LUMEN/)).toBeTruthy();
      await waitFor(async () => expect((await texts())[2]).toContain('mlat=41.00000'));
    });

    test('una cita que ya pasó no se da por cancelada al poner otra', async () => {
      const { texts } = await dateWith(jordiAt(hoursAgo(20)));
      expect(screen.queryByText('Ya tienes avisada una cita con Jordi')).toBeNull();
      await activate();
      await waitFor(async () => expect((await activeDate())?.matchName).toBe('Laia'));
      expect(await texts()).toHaveLength(2);
    });

    test('la cita deja de guardarse a los tres días', async () => {
      await dateWith(jordiAt(hoursAgo(73)));
      expect(await activeDate()).toBeNull();
    });

    test('la cita y la ayuda siguen a mano sin conexión y con la cuenta restringida', async () => {
      compileWith();
      await dateWith(jordiAt(hoursAgo(1)));
      mockServer({
        '/v1/citas/status': [
          serverFailure(500, 'INTERNAL'),
          status({ profile: PROFILE, restricted: true, ownPlan: 'plus' }),
        ],
      });
      await act(() => router.replace('/citas'));
      expect(await screen.findByText('Cita en curso')).toBeTruthy();
      await fireEvent.press(await screen.findByRole('button', { name: 'Reintentar' }));
      expect(await screen.findByText('Ahora no puedes usar Citas')).toBeTruthy();
      expect(screen.getByText('Cita en curso')).toBeTruthy();
      expect(screen.getByText('Sigues pagando Plus de Citas')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Ver la decisión' })).toBeTruthy();
    });

    /** Una cita que ya ha preguntado si todo va bien y no se ha contestado. */
    const askedAbout = async (hours = 3, checkAt = () => hoursAgo(1)) => {
      const start = hoursAgo(hours);
      await dateWith(async (marta) => {
        await jordiAt(start)(marta);
        const saved = JSON.parse((await SecureStore.getItemAsync('lumen.citas.cita'))!);
        await SecureStore.setItemAsync(
          'lumen.citas.cita',
          JSON.stringify({ ...saved, checkAt: checkAt(), checkDenied: false }),
        );
      });
      await act(() => router.replace('/citas/cita-en-curso'));
    };

    test('a «¿Todo bien?» se contesta que sí, y se vuelve a preguntar en dos horas (AVI-02)', async () => {
      await askedAbout();
      expect(await screen.findByText('¿Todo bien?')).toBeTruthy();
      expect(screen.queryByText(/^Te preguntaremos si todo va bien/)).toBeNull();
      jest.mocked(Notifications.scheduleNotificationAsync).mockClear();
      await fireEvent.press(screen.getByRole('button', { name: 'Todo bien, seguimos' }));
      expect(await screen.findByText(/^Te preguntaremos si todo va bien/)).toBeTruthy();
      expect(screen.queryByText('¿Todo bien?')).toBeNull();
      expect(Notifications.dismissNotificationAsync).toHaveBeenCalled();
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
      const { checkAt } = (await activeDate())!;
      expect(Date.parse(checkAt!) - Date.now()).toBeGreaterThan(1.9 * 3600_000);
    });

    test('con la cita abierta, «¿Todo bien?» sale a su hora', async () => {
      const soon = () => new Date(Date.now() + 1500).toISOString();
      await askedAbout(2, soon);
      expect(await screen.findByText(/^Te preguntaremos si todo va bien/)).toBeTruthy();
      expect(await screen.findByText('¿Todo bien?', {}, { timeout: 4000 })).toBeTruthy();
      expect(screen.queryByText(/^Te preguntaremos si todo va bien/)).toBeNull();
    });

    test('una cita que aún no ha empezado lo dice, y cambia al empezar', async () => {
      await dateWith(jordiAt(new Date(Date.now() + 2500).toISOString()));
      await act(() => router.replace('/citas/cita-en-curso'));
      expect(await screen.findByText('Tu próxima cita')).toBeTruthy();
      expect(await screen.findByText('Cita en curso', {}, { timeout: 5000 })).toBeTruthy();
    });

    test('al volver a la app se mira otra vez si ya hay permiso para preguntar', async () => {
      jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ granted: false } as never);
      await askedAbout(1, () => new Date(Date.now() + 3600_000).toISOString());
      expect(await screen.findByText(/^Sin permiso para enviarte avisos/)).toBeTruthy();
      jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ granted: true } as never);
      const calls = jest.mocked(AppState.addEventListener).mock.calls;
      const move = (to: 'background' | 'active') =>
        act(async () => {
          AppState.currentState = to;
          calls.forEach(([event, run]) => event === 'change' && run(to));
        });
      await move('background');
      await move('active');
      expect(await screen.findByText(/^Te preguntaremos si todo va bien/)).toBeTruthy();
    });

    test('pasadas doce horas, seguir dice cuándo se vuelve a preguntar (APP-04)', async () => {
      await askedAbout(13);
      expect(await screen.findByText('¿Fue todo bien?')).toBeTruthy();
      await fireEvent.press(await screen.findByRole('button', { name: 'Todo bien, seguimos' }));
      expect(await screen.findByText(/^Te preguntaremos si todo va bien/)).toBeTruthy();
      expect(screen.getByText('Cita en curso')).toBeTruthy();
    });

    test('en una cita larga, la segunda pregunta también se puede contestar (COD-02)', async () => {
      await askedAbout(11);
      await fireEvent.press(await screen.findByRole('button', { name: 'Todo bien, seguimos' }));
      expect(await screen.findByText(/^Te preguntaremos si todo va bien/)).toBeTruthy();
      const real = Date.now;
      const now = jest.spyOn(Date, 'now').mockImplementation(() => real() + 2.1 * 3600_000);
      await act(() => router.replace('/citas'));
      await act(() => router.push('/citas/cita-en-curso'));
      expect(await screen.findByText('¿Todo bien?')).toBeTruthy();
      now.mockRestore();
    });

    test('si se quita el permiso después, deja de prometer la pregunta (AVI-08)', async () => {
      await dateWith();
      await activate();
      expect(await screen.findByText(/^Te preguntaremos si todo va bien/)).toBeTruthy();
      jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ granted: false } as never);
      await act(() => router.replace('/citas'));
      await act(() => router.push('/citas/cita-en-curso'));
      expect(await screen.findByText(/^Sin permiso para enviarte avisos/)).toBeTruthy();
      expect(screen.queryByText(/^Te preguntaremos si todo va bien/)).toBeNull();
      jest.mocked(Notifications.getPermissionsAsync).mockResolvedValue({ granted: true } as never);
    });

    test('avisa de que un contacto que nunca ha escrito puede no verlo, y propone el último (AVI-01)', async () => {
      const { pere, marta } = await dateWith();
      const silent = 'Pere Font aún no te ha escrito en LUMEN';
      await fireEvent.changeText(screen.getByLabelText('Buscar por nombre o @usuario'), 'pere');
      await fireEvent.press(await screen.findByText('@perefont'));
      expect(await screen.findByText(silent)).toBeTruthy();
      await pere.sendText(TEST_ACCOUNT.id, 'social', 'Hola');
      await act(() => marta.sync());
      await waitFor(() => expect(screen.queryByText(silent)).toBeNull());
      await fireEvent.changeText(screen.getByLabelText('Hora'), '21:00');
      await fireEvent.press(screen.getByRole('button', { name: 'Activar' }));
      await fireEvent.press(await screen.findByRole('button', { name: 'Necesito ayuda' }));
      expect(await screen.findByText(/^Lo verá cuando abra LUMEN/)).toBeTruthy();
      expect(await lastContact()).toEqual(PERE);
    });

    test('pasada la medianoche se puede decir que la cita empezó ayer (AVI-04)', async () => {
      await dateWith();
      jest.useFakeTimers({ now: new Date(`${dayFromToday(1)}T00:15:00`) });
      mockServer({ [LAIA_MATCH_PATH]: [LAIA_MATCH] });
      await act(() => router.replace('/citas'));
      await act(() => router.push(`/citas/cita/${LAIA.accountId}`));
      await fireEvent.press(await screen.findByRole('button', { name: 'Ayer' }));
      await fireEvent.changeText(screen.getByLabelText('Hora'), '23:30');
      const weekday = new Intl.DateTimeFormat('es', { weekday: 'long' }).format(Date.now());
      expect(
        screen.getByRole('switch', {
          name: new RegExp(`^Te preguntaremos si todo va bien: ${weekday}.*01:30$`),
        }),
      ).toBeTruthy();
      jest.useRealTimers();
    });

    test('con la cuenta congelada la cita se abre, con el 112 aunque no haya chat (AVI-09)', async () => {
      await dateWith(jordiAt(hoursAgo(1)));
      const { account } = useSession.getState();
      useSession.setState({
        account: { ...account!, status: 'frozen', frozenAt: '2026-12-01T10:00:00.000Z' },
      });
      useMessaging.setState({ status: 'failed', runtime: null });
      await act(() => router.replace('/citas/cita-en-curso'));
      expect(await screen.findByText(/^Jordi · Bar/)).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Llamar al 112' })).toBeTruthy();
      useSession.setState({ account });
    });

    test('la petición de ayuda sale sin esperar al GPS', async () => {
      jest
        .mocked(Location.getCurrentPositionAsync)
        .mockReturnValueOnce(new Promise(() => undefined));
      const { texts } = await dateWith();
      await activate();
      await fireEvent.press(await screen.findByRole('button', { name: 'Necesito ayuda' }));
      expect(await screen.findByText('Mensaje enviado a Pere Font')).toBeTruthy();
      expect(screen.getByText('Buscando tu ubicación para enviarla…')).toBeTruthy();
      expect(await texts()).toHaveLength(2);
    });

    test('sin conexión no dice que ha avisado, y lo dice cuando el mensaje sale', async () => {
      const { server, marta, texts } = await dateWith();
      server.offline = true;
      await activate();
      expect(await screen.findByText('Pere Font aún no lo sabe')).toBeTruthy();
      expect(screen.queryByText('Se lo hemos enviado a Pere Font')).toBeNull();
      await fireEvent.press(screen.getByRole('button', { name: 'Necesito ayuda' }));
      expect(await screen.findByText('Aún no hemos podido avisar a Pere Font')).toBeTruthy();
      expect(screen.queryByText('Mensaje enviado a Pere Font')).toBeNull();

      server.offline = false;
      await act(() => marta.flushPending());
      expect(await screen.findByText('Mensaje enviado a Pere Font')).toBeTruthy();
      expect((await texts())[1]).toBe(
        'Necesito ayuda en mi cita con Laia Giró (@laiagiro en LUMEN) en Cafè del Teatre.',
      );
    });

    test('sin permiso de avisos no promete la comprobación', async () => {
      jest
        .mocked(Notifications.requestPermissionsAsync)
        .mockResolvedValueOnce({ granted: false } as never);
      const allowed = jest.mocked(Notifications.getPermissionsAsync);
      allowed.mockResolvedValue({ granted: false } as never);
      await dateWith();
      await activate();
      expect(await screen.findByText(/^Sin permiso para enviarte avisos/)).toBeTruthy();
      expect(screen.queryByText('Comprobación de las 23:00')).toBeNull();
      expect((await activeDate())?.checkAt).toBeNull();

      // Lo da en los ajustes y vuelve: se programa como si lo hubiera dado antes (APP-01).
      allowed.mockResolvedValue({ granted: true } as never);
      jest.mocked(Notifications.scheduleNotificationAsync).mockClear();
      await act(() => router.replace('/citas'));
      await act(() => router.push('/citas/cita-en-curso'));
      expect(await screen.findByText(/^Te preguntaremos si todo va bien: .*23:00$/)).toBeTruthy();
      expect(screen.queryByText(/^Sin permiso para enviarte avisos/)).toBeNull();
      expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledTimes(1);
      expect(await activeDate()).toMatchObject({ checkAt: expect.any(String), checkDenied: false });
    });

    test('al volver sigue diciendo que pidió ayuda, y a qué hora (APP-03)', async () => {
      await dateWith(jordiAt(hoursAgo(1)));
      await act(() => router.replace('/citas/cita-en-curso'));
      await fireEvent.press(await screen.findByRole('button', { name: 'Necesito ayuda' }));
      expect(await screen.findByText('También le hemos enviado tu ubicación.')).toBeTruthy();
      await act(() => router.replace('/citas'));
      await act(() => router.push('/citas/cita-en-curso'));
      expect(await screen.findByText('Mensaje enviado a Pere Font')).toBeTruthy();
      expect(screen.getByText(/^Has pedido ayuda a las \d\d:\d\d\.$/)).toBeTruthy();
    });

    test('una hora imposible o ya pasada se dice y no deja activar', async () => {
      await dateWith();
      await fireEvent.changeText(screen.getByLabelText('Hora'), '25:00');
      expect(screen.getByText('Escribe la hora así: 21:00')).toBeTruthy();
      const now = jest
        .spyOn(Date, 'now')
        .mockReturnValue(new Date(`${dayFromToday(0)}T22:00:00`).getTime());
      await fireEvent.press(screen.getByRole('button', { name: 'Hoy' }));
      await fireEvent.changeText(screen.getByLabelText('Hora'), '19:00');
      expect(screen.getByText('Esa hora ya ha pasado.')).toBeTruthy();
      expect(screen.getByRole('button', { name: 'Activar' })).toBeDisabled();
      now.mockRestore();
    });
  });
});

describe('Lo que falla a medias (auditoría de Citas, ronda 1)', () => {
  const both = () =>
    discoverOf([
      { profile: LAIA, distanceKm: 4 },
      { profile: JORDI, distanceKm: 12 },
    ]);
  const likesOf = (calls: { path: string; body: unknown }[]) =>
    calls.filter((c) => c.path === '/v1/citas/likes').map((c) => c.body);

  test('lo escrito para una persona no aparece en la hoja de la siguiente', async () => {
    mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/discover': both(),
      '/v1/citas/passes': [null],
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Like destacado a Laia' }));
    await fireEvent.changeText(screen.getByLabelText('Tu mensaje'), 'Hola Laia');
    await fireEvent.press(screen.getByRole('button', { name: 'Descartar a Laia', hidden: true }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Like destacado a Jordi' }));
    expect(screen.getByLabelText('Tu mensaje').props.value).toBe('');
  });

  test('la tarjeta no cambia sola si la lista llega en otro orden', async () => {
    let locate = () => {};
    jest.mocked(Location.getCurrentPositionAsync).mockReturnValueOnce(
      new Promise((resolve) => {
        locate = () => resolve({ coords: { latitude: 41.6, longitude: 0.6 } } as never);
      }),
    );
    const calls = mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/discover': [
        ...discoverOf([
          { profile: LAIA, distanceKm: 4 },
          { profile: JORDI, distanceKm: 12 },
        ]).slice(2),
        ...discoverOf([
          { profile: JORDI, distanceKm: 12 },
          { profile: LAIA, distanceKm: 4 },
        ]),
      ],
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    expect(await screen.findByText('Laia, 28')).toBeTruthy();
    locate();
    await waitFor(() =>
      expect(calls.filter((c) => c.path === '/v1/citas/discover').length).toBeGreaterThan(1),
    );
    expect(screen.getByText('Laia, 28')).toBeTruthy();
    expect(screen.queryByText('Jordi, 28')).toBeNull();
  });

  test('quien ya no está se dice y se pasa a la siguiente persona', async () => {
    mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/discover': both(),
      '/v1/citas/likes': [serverFailure(404, 'NOT_FOUND')],
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Me gusta Laia' }));
    expect(await screen.findByText('Jordi, 28')).toBeTruthy();
    expect(screen.getByText('Laia ya no está disponible.')).toBeTruthy();
  });

  test('el segundo toque de un doble toque no cuenta para la persona siguiente', async () => {
    const calls = mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/discover': both(),
      '/v1/citas/likes': [
        { match: false, superlikesLeft: 1 },
        { match: false, superlikesLeft: 1 },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Me gusta Laia' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Me gusta Jordi' }));
    expect(likesOf(calls)).toHaveLength(1);
    await settled();
    await fireEvent.press(screen.getByRole('button', { name: 'Me gusta Jordi' }));
    await waitFor(() => expect(likesOf(calls)).toHaveLength(2));
  });

  test('me gusta a una foto concreta (CIT-06)', async () => {
    const calls = mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/discover': both(),
      '/v1/citas/likes': [{ match: false, superlikesLeft: 1 }],
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Me gusta la foto 2' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar like' }));
    expect(await screen.findByText('Jordi, 28')).toBeTruthy();
    expect(likesOf(calls)).toEqual([
      {
        targetId: LAIA.accountId,
        item: { kind: 'foto', mediaId: PHOTOS[1] },
        comment: null,
        superlike: false,
      },
    ]);
  });

  test('si incógnito no se guarda, el interruptor vuelve atrás', async () => {
    mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/hidden': [{ contacts: 0, people: [] }],
      '/v1/citas/visibility': [serverFailure(500, 'INTERNAL')],
    });
    await renderRouter(routes(), { initialUrl: '/citas/ajustes' });
    await fireEvent.press(await screen.findByRole('switch', { name: /Modo incógnito/ }));
    expect(await screen.findByText(/Algo ha ido mal/)).toBeTruthy();
    expect(screen.getByRole('switch', { name: /Modo incógnito/ })).not.toBeChecked();
  });

  test('un fallo al abrir un match no dice que ya no existe', async () => {
    mockServer({
      '/v1/citas/status': withProfile(),
      [LAIA_MATCH_PATH]: [serverFailure(500, 'INTERNAL'), LAIA_MATCH],
    });
    await renderRouter(routes(), { initialUrl: `/citas/match/${LAIA.accountId}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByText('Os habéis gustado')).toBeTruthy();
  });

  test('un match deshecho por la otra persona sí lo dice', async () => {
    mockServer({
      '/v1/citas/status': withProfile(),
      [LAIA_MATCH_PATH]: [serverFailure(404, 'NOT_FOUND')],
      '/v1/citas/matches/ids': idsOf(),
    });
    await renderRouter(routes(), { initialUrl: `/citas/match/${LAIA.accountId}` });
    expect(await screen.findByText('Este match ya no existe')).toBeTruthy();
  });

  test.each([
    ['/citas/likes', '/v1/citas/likes/received'],
    ['/citas/matches', '/v1/citas/matches'],
  ])('sin perfil, %s lleva a crearlo', async (url, path) => {
    useSession.setState({ account: { ...TEST_ACCOUNT, verified: true } });
    mockServer({
      '/v1/citas/status': [status(), status()],
      [path]: [serverFailure(404, 'NOT_FOUND')],
      '/v1/citas/matches/ids': idsOf(),
    });
    await renderRouter(routes(), { initialUrl: url });
    expect(await screen.findByRole('button', { name: 'Crear mi perfil' })).toBeTruthy();
  });

  test('un perfil retirado por moderación lo dice y lleva a la decisión', async () => {
    mockServer({ '/v1/citas/status': [status({ profile: PROFILE, removed: true })] });
    await renderRouter(routes(), { initialUrl: '/citas' });
    expect(await screen.findByText('Tu perfil de Citas está retirado')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Ver la decisión' })).toBeTruthy();
  });

  test('abre el perfil de quien le ha dado like y lo descarta', async () => {
    const calls = mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/likes/received': [
        {
          visible: true,
          likes: [
            {
              profile: LAIA,
              item: { kind: 'respuesta', prompt: 'domingo' },
              comment: 'Me apunto al vermut',
              superlike: false,
              likedAt: '2026-12-20T20:00:00.000Z',
            },
          ],
        },
        { visible: true, likes: [] },
      ],
      [`/v1/citas/profiles/${LAIA.accountId}`]: [LAIA],
      '/v1/citas/passes': [null],
    });
    await renderRouter(routes(), { initialUrl: '/citas/likes' });
    expect(await screen.findByText('«Me apunto al vermut»')).toBeTruthy();
    expect(
      screen.getByText('A Laia le gustó tu respuesta «Un domingo perfecto es…».'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /^Laia, 28/ }));
    expect(await screen.findByText('Playa y libro')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Descartar a Laia' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/citas/passes')?.body).toEqual({
        targetId: LAIA.accountId,
      }),
    );
  });
});

describe('Ajustes, ocultarse, planes y likes recibidos (CIT-09, CIT-28, CIT-30, CIT-36)', () => {
  const hidden = (contacts = 0, people: PublicProfile[] = []) => ({ contacts, people });
  test('pausa, incógnito y ocultarse de los contactos de la agenda', async () => {
    const calls = mockServer({
      '/v1/citas/status': Array.from({ length: 3 }, () => status({ profile: PROFILE })),
      '/v1/citas/hidden': [hidden(), hidden(1)],
      '/v1/citas/hidden/contacts': [hidden(1)],
    });
    await renderRouter(routes(), { initialUrl: '/citas/ajustes' });
    await fireEvent.press(await screen.findByRole('switch', { name: /Pausar mi perfil/ }));
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: /Modo incógnito/ })).toBeEnabled(),
    );
    await fireEvent.press(screen.getByRole('switch', { name: /Modo incógnito/ }));
    await waitFor(() =>
      expect(bodiesOf(calls, '/v1/citas/visibility')).toEqual([
        { paused: true, incognito: false },
        { paused: true, incognito: true },
      ]),
    );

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
    compileWith();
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
        // Antes de cobrar se vuelve a mirar.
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
      [LAIA_MATCH_PATH]: [LAIA_MATCH],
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

describe('Seguridad y claridad (auditoría de Citas, ronda 2)', () => {
  const LIKES_PATH = '/v1/citas/likes/received';
  const threat = {
    visible: true,
    likes: [
      {
        profile: LAIA,
        item: { kind: 'foto', mediaId: LAIA.photos[0]! },
        comment: 'te voy a matar, zorra',
        superlike: true,
        likedAt: '2026-12-20T20:00:00.000Z',
      },
    ],
  };

  test('denuncia a alguien con quien ya no hay match', async () => {
    const calls = mockServer({
      '/v1/citas/matches/ended': [
        { people: [{ ...PERE, endedAt: '2026-12-20T20:00:00.000Z' }] },
        { people: [{ ...PERE, endedAt: '2026-12-20T20:00:00.000Z', reported: true }] },
      ],
      '/v1/citas/reports': [{ id: LAIA.accountId }],
    });
    await renderRouter(routes(), { initialUrl: '/citas/terminados' });
    await fireEvent.press(await screen.findByRole('button', { name: /^Pere Font/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Acoso o amenazas' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar denuncia' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Entendido' }));
    expect(calls.find((c) => c.path === '/v1/citas/reports')?.body).toMatchObject({
      targetId: PERE.accountId,
      reason: 'acoso',
    });
    expect(await screen.findByText('Ya enviaste una denuncia')).toBeTruthy();
  });

  test('un match que ya no existe lleva a poder denunciar', async () => {
    mockServer({
      '/v1/citas/status': withProfile(),
      [LAIA_MATCH_PATH]: [serverFailure(404, 'NOT_FOUND')],
      '/v1/citas/matches/ids': idsOf(),
      '/v1/citas/matches/ended': [{ people: [] }],
    });
    await renderRouter(routes(), { initialUrl: `/citas/match/${LAIA.accountId}` });
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Denunciar a alguien que ya no ves' }),
    );
    await waitFor(() => expect(screen).toHavePathname('/citas/terminados'));
  });

  test('un mensaje ofensivo llega oculto; al contestar se ve qué le gustó y se responde a algo suyo', async () => {
    const calls = mockServer({
      [LIKES_PATH]: [threat, threat],
      [`/v1/citas/profiles/${LAIA.accountId}`]: [LAIA],
      '/v1/citas/likes': [{ match: false, superlikesLeft: 1 }],
      '/v1/citas/status': withProfile(),
    });
    await renderRouter(routes(), { initialUrl: `/citas/persona/${LAIA.accountId}?responder=1` });
    expect(await screen.findByText('A Laia le gustó una de tus fotos.')).toBeTruthy();
    expect(screen.queryByText(/te voy a matar/)).toBeNull();
    await fireEvent.press(
      screen.getByRole('button', { name: /^Mensaje que puede resultar ofensivo/ }),
    );
    expect(screen.getByText('«te voy a matar, zorra»')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Me gusta la foto 1' }));
    expect(screen.queryByRole('button', { name: 'Enviar like destacado' })).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Tu mensaje'), 'Hola');
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar like' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/citas/likes')?.body).toMatchObject({
        targetId: LAIA.accountId,
        item: { kind: 'foto', mediaId: LAIA.photos[0] },
        comment: 'Hola',
      }),
    );
  });

  test('antes de enviar un mensaje ofensivo con el me gusta, avisa', async () => {
    const calls = mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/discover': discoverOf([
        {
          profile: LAIA,
          distanceKm: null,
          far: true,
          superlike: true,
          liked: { item: { kind: 'respuesta', prompt: 'domingo' }, comment: '¿Vamos al mercado?' },
        },
      ]),
      '/v1/citas/likes': [{ match: false, superlikesLeft: 0 }],
    });
    const sent = () => calls.filter((c) => c.path === '/v1/citas/likes').length;
    await renderRouter(routes(), { initialUrl: '/citas' });
    expect(await screen.findByText('Te ha dado un like destacado')).toBeTruthy();
    // Un destacado se lee antes de decidir (MEJ-01), y se dice que está lejos (MEJ-10).
    expect(screen.getByText('«¿Vamos al mercado?»')).toBeTruthy();
    expect(
      screen.getByText('A Laia le gustó tu respuesta «Un domingo perfecto es…».'),
    ).toBeTruthy();
    expect(screen.getByText('A más de 500 km')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Like destacado a Laia' }));
    await fireEvent.changeText(screen.getByLabelText('Tu mensaje'), 'zorra');
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar like destacado' }));
    expect(await screen.findByText('¿Seguro que quieres enviar esto?')).toBeTruthy();
    expect(sent()).toBe(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar igualmente' }));
    await waitFor(() => expect(sent()).toBe(1));
  });

  test('sin destacados lo explica y corrige cuántos quedan', async () => {
    const spent = serverFailure(429, 'RATE_LIMITED', { 'Retry-After': String(5 * 86_400) });
    mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/discover': discoverOf([{ profile: LAIA, distanceKm: 4 }]),
      '/v1/citas/likes': [spent],
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Like destacado a Laia' }));
    expect(screen.getByText('Te queda 1 like destacado.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar like destacado' }));
    expect((await screen.findAllByText(/^No te quedan likes destacados/)).length).toBe(2);
    expect(screen.queryByText('Te queda 1 like destacado.')).toBeNull();
  });

  test('sin más perfiles, cuenta a quien espera respuesta y no encaja', async () => {
    mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/discover': discoverOf([]),
      '/v1/citas/matches': [{ matches: [], likesReceived: 2 }],
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    expect(await screen.findByText('2 personas te han dado like y no salen aquí')).toBeTruthy();
  });

  test('sin ubicación, las preferencias dicen que la distancia no se aplica', async () => {
    jest
      .mocked(Location.getForegroundPermissionsAsync)
      .mockResolvedValueOnce({ granted: false, canAskAgain: true } as never);
    mockServer({ '/v1/citas/status': withProfile() });
    await renderRouter(routes(), { initialUrl: '/citas/preferencias' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Compartir mi ubicación' }));
    await waitFor(() => expect(screen.queryByText('No podemos filtrar por distancia')).toBeNull());
  });

  test('con el perfil retirado aún se puede borrar', async () => {
    const calls = mockServer({
      '/v1/citas/status': [status({ profile: PROFILE, removed: true }), status({ removed: true })],
      '/v1/citas/profile': [null],
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Borrar mi perfil de Citas' }));
    await fireEvent.press(
      screen.getAllByRole('button', { name: 'Borrar mi perfil de Citas' }).at(-1)!,
    );
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Borrar mi perfil de Citas' })).toBeNull(),
    );
    expect(calls.some((c) => c.path === '/v1/citas/profile')).toBe(true);
    expect(screen.getByText('Tu perfil de Citas está retirado')).toBeTruthy();
  });

  test('al editar se corrige una respuesta y se guarda sin pasar por los tres pasos', async () => {
    const calls = mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/profile': [PROFILE],
    });
    await rewriteSunday();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Guardar' })[0]!);
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/citas/profile')?.body).toMatchObject({
        answers: expect.arrayContaining([{ prompt: 'domingo', kind: 'texto', text: 'Montaña' }]),
      }),
    );
  });
});

describe('Con la red lenta o cambios de la otra persona (auditoría de Citas, ronda 2)', () => {
  const [FIRST, SECOND] = [
    { profile: LAIA, distanceKm: 4 },
    { profile: JORDI, distanceKm: 4 },
  ];
  const PERSON = `/citas/persona/${LAIA.accountId}?responder=1`;
  const answering = (change: Parameters<typeof mockServer>[0] = {}) =>
    mockServer({
      '/v1/citas/likes/received': [
        { visible: true, likes: [] },
        { visible: true, likes: [] },
      ],
      [`/v1/citas/profiles/${LAIA.accountId}`]: [LAIA, LAIA],
      '/v1/citas/status': withProfile(),
      ...change,
    });
  /** Una respuesta que no llega hasta que la prueba lo dice. */
  const later = () => {
    let answer!: () => void;
    const wait = new Promise<void>((resolve) => (answer = resolve));
    return { wait, answer: () => act(async () => answer()) };
  };

  test('mientras se envía se ve cuál es y no se puede elegir otra cosa', async () => {
    const { wait, answer } = later();
    jest.spyOn(citasApi, 'pass').mockReturnValueOnce(wait as never);
    mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/discover': discoverOf([FIRST!, SECOND!]),
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Descartar a Laia' }));
    expect(screen.getByRole('button', { name: 'Descartar a Laia' })).toBeBusy();
    expect(screen.getByRole('button', { name: 'Me gusta Laia' })).toBeDisabled();
    await answer();
    expect(await screen.findByRole('button', { name: 'Me gusta Jordi' })).toBeEnabled();
  });

  test('un match que llega cuando ya se está en otro sitio no saca de él', async () => {
    const { wait, answer } = later();
    jest
      .spyOn(citasApi, 'like')
      .mockReturnValueOnce(wait.then(() => ({ match: true, superlikesLeft: 1 })) as never);
    answering();
    await renderRouter(routes(), { initialUrl: PERSON });
    await fireEvent.press(await screen.findByRole('button', { name: 'Me gusta Laia' }));
    await act(async () => router.push('/citas/ajustes'));
    await answer();
    expect(screen).toHavePathname('/citas/ajustes');
  });

  test('si ya no está al contestarle, se dice en vez de volver como si nada', async () => {
    answering({ '/v1/citas/likes': [serverFailure(404, 'NOT_FOUND')] });
    await renderRouter(routes(), { initialUrl: PERSON });
    await fireEvent.press(await screen.findByRole('button', { name: 'Me gusta Laia' }));
    expect(await screen.findByText('Laia ya no está disponible.')).toBeTruthy();
  });

  test('si ha cambiado la foto que gustaba, lo explica y conserva el mensaje', async () => {
    mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/discover': discoverOf([FIRST!]),
      '/v1/citas/likes': [serverFailure(400, 'VALIDATION_FAILED')],
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Me gusta la foto 1' }));
    await fireEvent.changeText(screen.getByLabelText('Tu mensaje'), 'Qué bien se está ahí');
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar like' }));
    expect(await screen.findByText(/^Ha cambiado esa parte de su perfil/)).toBeTruthy();
    expect(screen.getByLabelText('Tu mensaje').props.value).toBe('Qué bien se está ahí');
  });

  test('si le retiran el perfil mientras mira, la portada lo dice', async () => {
    mockServer({
      '/v1/citas/status': [
        status({ profile: PROFILE }),
        status({ profile: PROFILE, removed: true }),
      ],
      '/v1/citas/discover': discoverOf([FIRST!]),
      '/v1/citas/passes': [serverFailure(403, 'FORBIDDEN')],
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Descartar a Laia' }));
    expect(await screen.findByText('Tu perfil de Citas está retirado')).toBeTruthy();
  });

  test('sin permiso pero con una zona guardada, no dice que no la tiene y deja borrarla', async () => {
    jest
      .mocked(Location.getForegroundPermissionsAsync)
      .mockResolvedValueOnce({ granted: false, canAskAgain: true } as never);
    const calls = mockServer({
      '/v1/citas/status': [status({ profile: PROFILE, located: true })],
      '/v1/modes/dating': [
        {
          mode: 'dating',
          enabled: true,
          visibility: 'verified',
          messages: 'matches',
          location: 'nobody',
        },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/citas/preferencias' });
    expect(await screen.findByText('La distancia se mide desde tu última zona')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Borrar mi ubicación' }));
    expect(await screen.findByText('No podemos filtrar por distancia')).toBeTruthy();
    expect(calls.find((c) => c.path === '/v1/modes/dating')?.body).toEqual({ location: 'nobody' });
  });

  test('si falla una foto de varias, las que ya habían subido se quedan', async () => {
    mockServer({
      '/v1/citas/status': [status()],
      '/v1/citas/media/photo': [photoMedia(PHOTOS[0]!), serverFailure(500, 'INTERNAL')],
    });
    await renderRouter(routes(), { initialUrl: '/citas/perfil' });
    await fireEvent.changeText(await screen.findByLabelText('Día'), '2');
    await fireEvent.changeText(screen.getByLabelText('Mes'), '3');
    await fireEvent.changeText(screen.getByLabelText('Año'), '2000');
    await fireEvent.press(screen.getByRole('button', { name: 'Mujer' }));
    // Nadie elige por ti qué buscas (MEJ-09).
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeDisabled();
    await fireEvent.press(screen.getByText('Aún no lo sé'));
    await fireEvent.press(screen.getByRole('button', { name: 'Continuar' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Añadir foto' }));
    expect(await screen.findByText(/^Alguna foto no se ha subido/)).toBeTruthy();
    expect(screen.getByLabelText('Foto 1')).toBeTruthy();
    expect(screen.queryByLabelText('Foto 2')).toBeNull();
  });

  test('cambiar de pregunta no borra lo escrito', async () => {
    mockServer({ '/v1/citas/status': withProfile() });
    await rewriteSunday();
    await fireEvent.press(screen.getByRole('button', { name: 'Elegir otra pregunta' }));
    await fireEvent.press(screen.getAllByText('Un domingo perfecto es…').at(-1)!);
    expect(screen.getByLabelText('Tu respuesta').props.value).toBe('Montaña');
  });
});

describe('Estados de la cuenta y promesas de la app (auditoría de Citas, ronda 3)', () => {
  test('un match que ahora no está disponible no se da por perdido', async () => {
    mockServer({
      '/v1/citas/status': withProfile(),
      [LAIA_MATCH_PATH]: [serverFailure(404, 'NOT_FOUND')],
      '/v1/citas/matches/ids': [{ accountIds: [], suspended: [LAIA.accountId] }],
    });
    await renderRouter(routes(), { initialUrl: `/citas/match/${LAIA.accountId}` });
    expect(await screen.findByText('Ahora no está disponible')).toBeTruthy();
    expect(screen.queryByText('Este match ya no existe')).toBeNull();
  });

  test('un match nuevo sale en «Tu turno» con su pregunta y abre su pantalla', async () => {
    const server = new FakeMessagingServer();
    const runtime = await server.runtime(TEST_ACCOUNT.id, PEOPLE);
    useMessaging.setState({ status: 'ready', runtime });
    mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/matches': matchesOf(),
      '/v1/citas/matches/ids': [
        ...Array.from({ length: 3 }, () => ({
          accountIds: [LAIA.accountId],
          suspended: [JORDI.accountId],
        })),
      ],
      [LAIA_MATCH_PATH]: [LAIA_MATCH],
    });
    await renderRouter(routes(), { initialUrl: '/citas/matches' });
    expect(await screen.findByText('Tu turno')).toBeTruthy();
    expect(screen.getByText('1 match no está disponible ahora')).toBeTruthy();
    await fireEvent.press(await screen.findByRole('button', { name: /Nuevo/ }));
    expect(await screen.findByText('Os habéis gustado')).toBeTruthy();
  });

  test('en «Tu turno», quien espera respuesta va antes que los matches nuevos (USO-04)', async () => {
    const { marta, laia } = await chatWithLaia();
    const newcomer = { ...LAIA_MATCH, profile: JORDI };
    mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/matches': matchesOf([newcomer, LAIA_MATCH]),
      '/v1/citas/matches/ids': idsOf(LAIA.accountId, JORDI.accountId),
    });
    await laia.sendText(TEST_ACCOUNT.id, 'dating', '¿Un café?');
    await marta.sync();
    await renderRouter(routes(), { initialUrl: '/citas/matches' });
    await screen.findByText(/¿Un café\?/);
    const rows = screen.getAllByRole('button');
    const placeOf = (name: RegExp) => rows.indexOf(screen.getByRole('button', { name }));
    expect(placeOf(/¿Un café\?/)).toBeLessThan(placeOf(/Nuevo/));
  });

  test('sin perfil se puede dejar el plan que se sigue pagando, y no comprar otro', async () => {
    compileWith();
    const calls = mockServer({
      '/v1/citas/status': [status({ ownPlan: 'plus', plan: 'plus' }), status(), status()],
      '/v1/citas/plan': [status()],
    });
    await renderRouter(routes(), { initialUrl: '/citas/planes' });
    expect(await screen.findByText('Sigues pagando Plus de Citas')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /^Elegir/ })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Dejar mi plan de Citas' }));
    await fireEvent.press(
      screen.getAllByRole('button', { name: 'Dejar mi plan de Citas' }).at(-1)!,
    );
    await waitFor(() => expect(calls.some((c) => c.path === '/v1/citas/plan')).toBe(true));
  });

  test('una respuesta ofensiva a la pregunta del match se avisa antes de enviar', async () => {
    const server = new FakeMessagingServer();
    const runtime = await server.runtime(TEST_ACCOUNT.id, PEOPLE);
    useMessaging.setState({ status: 'ready', runtime });
    const send = jest.spyOn(runtime, 'sendText');
    mockServer({ '/v1/citas/status': withProfile(), [LAIA_MATCH_PATH]: [LAIA_MATCH] });
    await renderRouter(routes(), { initialUrl: `/citas/match/${LAIA.accountId}` });
    await screen.findByText('Os habéis gustado');
    await fireEvent.changeText(screen.getByLabelText(/respuesta/i), 'eres una puta');
    await fireEvent.press(screen.getByRole('button', { name: /^(Responder|Escribir) a Laia/ }));
    expect(send).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /^(Responder|Escribir) a Laia/ })).toBeNull();
  });

  test('denunciar desde su chat llega como denuncia de Citas, aunque luego se bloquee', async () => {
    const { marta, laia } = await chatWithLaia();
    const calls = mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/matches/ids': idsOf(LAIA.accountId),
      '/v1/citas/reports': [{ id: LAIA.accountId }],
    });
    await laia.sendText(TEST_ACCOUNT.id, 'dating', 'Mándame dinero');
    await marta.sync();
    const [message] = await marta.thread('dating', LAIA.accountId);
    const onDone = jest.fn();
    await render(
      <ThemeProvider>
        <ReportSheet runtime={marta} message={message!} onClose={jest.fn()} onDone={onDone} />
      </ThemeProvider>,
    );
    await fireEvent.press(screen.getByText('Estafa'));
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar denuncia' }));
    await screen.findByText(/no podrá verte ni escribirte en LUMEN/);
    expect(onDone).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Entendido' }));
    expect(onDone).toHaveBeenCalledWith(true);
    const paths = calls.map((c) => c.path);
    expect(paths.indexOf('/v1/citas/reports')).toBeLessThan(paths.indexOf('/v1/blocks'));
    expect(paths).not.toContain('/v1/messaging/reports');
    expect(calls.find((c) => c.path === '/v1/citas/reports')?.body).toMatchObject({
      targetId: LAIA.accountId,
      reason: 'estafa',
      messages: [{ text: 'Mándame dinero' }],
    });
  });

  test.each([
    ['Deshacer el match', 'Deshacer el match'],
    [/^Bloquear/, /^Bloquear/],
  ])('tras «%s» desde su chat no queda nada suyo detrás (APP-02)', async (option, confirm) => {
    await chatWithLaia();
    mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/matches': [matchesOf()[0], ...matchesOf([])],
      '/v1/citas/matches/ids': [...idsOf(LAIA.accountId), ...idsOf()],
      [LAIA_MATCH_PATH]: [LAIA_MATCH, null],
      '/v1/blocks': [null],
    });
    const chat = `/mensajes/${LAIA.accountId}?modo=dating` as const;
    await renderRouter(routes(), { initialUrl: '/citas/matches' });
    await act(() => router.push(chat));
    await act(() => router.push(`/mensajes/contacto/${LAIA.accountId}?modo=dating`));
    await act(() => router.push(`/citas/match/${LAIA.accountId}`));
    await fireEvent.press(await screen.findByRole('button', { name: 'Opciones de Laia' }));
    await fireEvent.press(await screen.findByText(option));
    await fireEvent.press(await screen.findByRole('button', { name: confirm }));
    await waitFor(() => expect(screen).toHavePathname('/citas/matches'));
    expect(router.canDismiss()).toBe(false);
  });

  test('un mensaje sin leer se señala en la pestaña de Matches y su chat sale en la lista', async () => {
    const { marta, laia } = await chatWithLaia();
    mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/matches': matchesOf(),
      '/v1/citas/matches/ids': idsOf(LAIA.accountId),
    });
    await laia.sendText(TEST_ACCOUNT.id, 'dating', 'Hola, Marta');
    await marta.sync();
    await renderRouter(routes(), { initialUrl: '/citas/matches' });
    expect(await screen.findByText('Hola, Marta')).toBeTruthy();
    expect(await screen.findByLabelText('Matches, con mensajes sin leer')).toBeTruthy();
  });
});

describe('El chat y quien va con malas intenciones (auditoría de Citas, ronda 4)', () => {
  const IDS = '/v1/citas/matches/ids';
  afterEach(() => jest.restoreAllMocks());
  const realNow = Date.now;
  let skew = 0;
  /** Pasa el tiempo solo para lo que mira la hora, y no vuelve atrás de una prueba a otra. */
  const later = (ms: number) => {
    skew += ms;
    jest.spyOn(Date, 'now').mockImplementation(() => realNow() + skew);
  };
  /** Un chat que ya estaba en marcha, y lo que contesta el servidor la próxima vez. */
  async function talking(...answers: unknown[]) {
    const { marta, laia } = await chatWithLaia();
    mockServer({ [IDS]: idsOf(LAIA.accountId) });
    later(120_000);
    await laia.sendText(TEST_ACCOUNT.id, 'dating', 'Hola');
    await marta.sync();
    expect(await marta.thread('dating', LAIA.accountId)).toHaveLength(1);
    mockServer({ [IDS]: answers });
    later(300_000);
    return { marta, laia, said: () => marta.thread('dating', LAIA.accountId) };
  }

  test('tras deshacer el match no llega nada más, tampoco mucho después', async () => {
    const { marta, laia, said } = await talking({ accountIds: [] }, { accountIds: [] });
    await laia.sendText(TEST_ACCOUNT.id, 'dating', '¿Por qué me has borrado?');
    await marta.sync();
    expect(await said()).toEqual([]);
  });

  test.each([
    ['sin conexión', new TypeError('Network request failed')],
    ['con el servidor caído', serverFailure(500, 'INTERNAL')],
    ['sin poder usar Citas', serverFailure(403, 'FORBIDDEN')],
  ])('%s no se borra el chat', async (_when, failure) => {
    const { marta, said } = await talking(failure, failure, failure);
    await marta.enforcePolicies();
    expect(await said()).toHaveLength(1);
  });

  test('con el match en pausa el chat se queda como estaba', async () => {
    const paused = { accountIds: [LAIA.accountId], suspended: [LAIA.accountId] };
    const { marta, said } = await talking(paused, paused, paused);
    await marta.enforcePolicies();
    expect(await said()).toHaveLength(1);
  });

  test('sin poder usar Citas no se escribe, tampoco si el reloj se atrasa', async () => {
    mockServer({ [IDS]: [{ accountIds: [LAIA.accountId] }, serverFailure(403, 'FORBIDDEN')] });
    later(300_000);
    expect(await chatRules.dating!.paused!(LAIA.accountId)).toBe(false);
    later(-200_000);
    expect(await chatRules.dating!.paused!(LAIA.accountId)).toBe(true);
    later(200_000);
  });

  test('los matches que llegan tras cambiar de cuenta no valen para la nueva', async () => {
    const { account } = useSession.getState();
    jest.spyOn(citasApi, 'matchIds').mockImplementationOnce(async () => {
      useSession.setState({ account: { ...account!, id: PERE.accountId } });
      return { accountIds: [LAIA.accountId], suspended: [] };
    });
    await expect(loadMatchIds()).rejects.toThrow('Otra cuenta');
    useSession.setState({ account });
  });

  test('las fotos llegan ocultas y se avisa de lo ofensivo (CIT-21, CIT-22)', () => {
    expect(chatRules.dating).toMatchObject({ hideMedia: true, screenOffensive: true });
  });

  test('si al bloquear no se puede separar en Citas, se dice', async () => {
    mockServer({ [LAIA_MATCH_PATH]: [serverFailure(500, 'INTERNAL')] });
    await expect(chatRules.dating!.onPart!(LAIA.accountId)).rejects.toMatchObject({
      code: 'INTERNAL',
    });
  });

  test('deshacer el match borra el chat de este móvil en el momento', async () => {
    const { said } = await talking();
    mockServer({
      '/v1/citas/status': withProfile(),
      [LAIA_MATCH_PATH]: [LAIA_MATCH, null],
      '/v1/citas/matches': matchesOf([]),
      // Sin poder preguntar con quién hay match, solo lo borra haberlo deshecho.
      [IDS]: Array.from({ length: 4 }, () => serverFailure(500, 'INTERNAL')),
    });
    await renderRouter(routes(), { initialUrl: `/citas/match/${LAIA.accountId}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Opciones de Laia' }));
    await fireEvent.press(await screen.findByText('Deshacer el match'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Deshacer el match' }));
    await waitFor(async () => expect(await said()).toEqual([]));
  });

  test('lo que se escribe antes de que llegue el borrador no se pierde', async () => {
    const { marta } = await talking();
    let give = (_draft: string) => {};
    jest.spyOn(marta, 'draft').mockReturnValue(new Promise((resolve) => (give = resolve)));
    mockServer({ [IDS]: idsOf(LAIA.accountId) });
    await renderRouter(routes(), { initialUrl: `/mensajes/${LAIA.accountId}?modo=dating` });
    await fireEvent.changeText(await screen.findByLabelText('Mensaje'), 'Nuevo');
    await act(async () => give('Viejo'));
    expect(screen.getByLabelText('Mensaje').props.value).toBe('Nuevo');
  });

  test('una encuesta ofensiva también llega oculta, y se avisa antes de enviarla', async () => {
    const { marta, laia } = await talking(...idsOf(LAIA.accountId));
    const poll = { question: '¿Eres una puta?', options: ['Sí', 'No'], multiple: false };
    await laia.send(TEST_ACCOUNT.id, 'dating', { kind: 'poll', poll });
    await marta.sync();
    await renderRouter(routes(), { initialUrl: `/mensajes/${LAIA.accountId}?modo=dating` });
    expect(
      await screen.findByRole('button', { name: /^Mensaje que puede resultar ofensivo/ }),
    ).toBeTruthy();
    expect(screen.queryByText(/puta/)).toBeNull();

    const send = jest.spyOn(marta, 'send');
    await fireEvent.press(screen.getByRole('button', { name: 'Adjuntar' }));
    // Pedir dinero es lo primero que hace una estafa: en Citas no hay atajo.
    expect(screen.queryByText('Pedir dinero')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Encuesta' }));
    await fireEvent.changeText(await screen.findByLabelText('Pregunta'), 'zorra');
    await fireEvent.changeText(screen.getByLabelText('Opción 1'), 'Sí');
    await fireEvent.changeText(screen.getByLabelText('Opción 2'), 'No');
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar encuesta' }));
    expect(await screen.findByText('¿Seguro que quieres enviar esto?')).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar igualmente' }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  });

  test('con la conversación en marcha, el match no vuelve a pedir la pregunta y ofrece despedirse', async () => {
    await talking();
    mockServer({
      '/v1/citas/status': withProfile(),
      [LAIA_MATCH_PATH]: [LAIA_MATCH, LAIA_MATCH],
      [IDS]: idsOf(LAIA.accountId),
    });
    await renderRouter(routes(), { initialUrl: `/citas/match/${LAIA.accountId}` });
    expect(await screen.findByRole('button', { name: 'Escribir a Laia' })).toBeTruthy();
    expect(screen.queryByLabelText('Tu respuesta')).toBeNull();
    expect(screen.queryByText('¿Playa o montaña? Justifica tu respuesta.')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Opciones de Laia' }));
    await fireEvent.press(await screen.findByText('Despedirme'));
    // Se deja escrito en el chat, sin enviarlo.
    expect(await screen.findByDisplayValue(/^Me ha gustado hablar contigo/)).toBeTruthy();
  });

  test('la despedida va detrás de lo que se estaba escribiendo, sin borrarlo (AVI-11)', async () => {
    const { marta } = await talking();
    await marta.saveDraft(LAIA.accountId, 'dating', 'Te estaba escribiendo');
    mockServer({
      '/v1/citas/status': withProfile(),
      [LAIA_MATCH_PATH]: [LAIA_MATCH, LAIA_MATCH],
      [IDS]: idsOf(LAIA.accountId),
    });
    await renderRouter(routes(), { initialUrl: `/citas/match/${LAIA.accountId}` });
    await screen.findByRole('button', { name: 'Escribir a Laia' });
    await fireEvent.press(screen.getByRole('button', { name: 'Opciones de Laia' }));
    await fireEvent.press(await screen.findByText('Despedirme'));
    expect(
      await screen.findByDisplayValue(/^Te estaba escribiendo\s+Me ha gustado hablar contigo/),
    ).toBeTruthy();
  });

  test('despedirse desde el propio chat vuelve a él, y no deja lo enviado como borrador (COD-03)', async () => {
    const { marta, said } = await talking();
    mockServer({
      '/v1/citas/status': withProfile(),
      [LAIA_MATCH_PATH]: [LAIA_MATCH, LAIA_MATCH],
      [IDS]: idsOf(LAIA.accountId),
    });
    await renderRouter(routes(), { initialUrl: `/mensajes/${LAIA.accountId}?modo=dating` });
    await fireEvent.changeText(await screen.findByLabelText('Mensaje'), 'Te estaba escribiendo');
    await waitFor(async () =>
      expect(await marta.draft(LAIA.accountId, 'dating')).toBe('Te estaba escribiendo'),
    );
    await act(() => router.push(`/citas/match/${LAIA.accountId}`));
    await fireEvent.press(await screen.findByRole('button', { name: 'Opciones de Laia' }));
    await fireEvent.press(await screen.findByText('Despedirme'));
    await screen.findByDisplayValue(/^Te estaba escribiendo\s+Me ha gustado hablar contigo/);
    // Es el mismo chat, no otro encima: el de debajo se quedaría con el texto ya enviado.
    expect(screen.getAllByLabelText('Mensaje', { includeHiddenElements: true })).toHaveLength(1);
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar' }));
    await waitFor(async () => expect(await said()).toHaveLength(2));
    await act(() => router.replace('/citas'));
    expect(await marta.draft(LAIA.accountId, 'dating')).toBeFalsy();
  });

  test('sin conversación no se ofrece despedirse (AVI-10)', async () => {
    await chatWithLaia();
    mockServer({ '/v1/citas/status': withProfile(), [LAIA_MATCH_PATH]: [LAIA_MATCH] });
    await renderRouter(routes(), { initialUrl: `/citas/match/${LAIA.accountId}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Opciones de Laia' }));
    expect(await screen.findByText('Seguridad en la cita')).toBeTruthy();
    expect(screen.queryByText('Despedirme')).toBeNull();
  });

  test.each([
    ['match', LAIA_MATCH_PATH, 'Este match ya no existe'],
    ['persona', `/v1/citas/profiles/${LAIA.accountId}`, 'Esta persona ya no está en Citas'],
  ])(
    'en %s, a quien no puede entrar no se le dice que la otra persona se fue (AVI-12)',
    async (route, path, gone) => {
      mockServer({
        '/v1/citas/status': withProfile(),
        '/v1/citas/discover': discoverOf([]),
        [path]: [serverFailure(403, 'FORBIDDEN')],
      });
      await renderRouter(routes(), { initialUrl: `/citas/${route}/${LAIA.accountId}` });
      await waitFor(() => expect(screen).toHavePathname('/citas'));
      expect(screen.queryByText(gone)).toBeNull();
    },
  );

  test('un match antiguo o con el chat oculto no sale como nuevo', async () => {
    const { marta } = await talking();
    await marta.setSecretCode('1234');
    await marta.setHidden(LAIA.accountId, 'dating', true);
    const old = { ...LAIA_MATCH, profile: JORDI, matchedAt: '2026-01-01T10:00:00.000Z' };
    mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/matches': matchesOf([LAIA_MATCH, old]),
      [IDS]: idsOf(LAIA.accountId, JORDI.accountId),
    });
    await renderRouter(routes(), { initialUrl: '/citas/matches' });
    expect(await screen.findByRole('button', { name: 'Abrir el match con Jordi' })).toBeTruthy();
    await settled();
    // El antiguo sin mensajes tiene su sección; el oculto no se delata (MEJ-04).
    expect(screen.getByText('Aún no habéis hablado')).toBeTruthy();
    expect(screen.queryByText('Nuevo')).toBeNull();
  });

  test('sin conexión, Matches enseña los chats de este móvil', async () => {
    await talking();
    const down = () => new TypeError('Network request failed');
    mockServer({
      '/v1/citas/matches': [down(), down(), down()],
      [IDS]: [down(), down(), down()],
    });
    await renderRouter(routes(), { initialUrl: '/citas/matches' });
    expect(await screen.findByText('Hola')).toBeTruthy();
  });

  test('denunciar un match con el chat oculto lleva sus mensajes y lo bloquea en todo LUMEN', async () => {
    const { marta } = await talking();
    await marta.setSecretCode('1234');
    await marta.setHidden(LAIA.accountId, 'dating', true);
    const calls = mockServer({
      '/v1/citas/status': withProfile(),
      [LAIA_MATCH_PATH]: [LAIA_MATCH],
      [IDS]: idsOf(LAIA.accountId),
      '/v1/citas/reports': [{ id: LAIA.accountId }],
    });
    await renderRouter(routes(), { initialUrl: `/citas/match/${LAIA.accountId}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Opciones de Laia' }));
    await fireEvent.press(await screen.findByText('Denunciar a Laia'));
    await fireEvent.press(await screen.findByText('Estafa o pide dinero'));
    expect(await screen.findByRole('switch', { name: /Adjuntar/ })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar denuncia' }));
    expect(await screen.findByText(/^Laia no podrá verte ni escribirte en LUMEN/)).toBeTruthy();
    expect(calls.find((c) => c.path === '/v1/citas/reports')?.body).toMatchObject({
      messages: [{ text: 'Hola' }],
    });
    expect(calls.some((c) => c.path === '/v1/blocks')).toBe(true);
  });

  test('un me gusta no lleva teléfonos ni enlaces', async () => {
    mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/discover': discoverOf([{ profile: LAIA, distanceKm: 4 }]),
      '/v1/citas/likes': [serverFailure(429, 'RATE_LIMITED', { 'Retry-After': '40000' })],
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Me gusta la foto 1' }));
    const send = () => screen.getByRole('button', { name: 'Enviar like' });
    await fireEvent.changeText(screen.getByLabelText('Tu mensaje'), 'Escríbeme al 612 345 678');
    expect(screen.getByText(/^Quita «612 345 678»\. Antes del match/)).toBeTruthy();
    expect(send()).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('Tu mensaje'), 'Hola');
    await fireEvent.press(send());
    expect(await screen.findByText(/^Hoy ya has dado todos tus likes/)).toBeTruthy();
  });

  test('al rehacer el perfil, la fecha y el género son los de antes', async () => {
    const former = { birthDate: '1999-05-14', gender: 'mujer' as const };
    mockServer({ '/v1/citas/status': [status({ former }), status({ former })] });
    await renderRouter(routes(), { initialUrl: '/citas/perfil' });
    expect(await screen.findByText(/^Hace poco borraste un perfil/)).toBeTruthy();
    expect(screen.getByText('Mujer')).toBeTruthy();
    expect(screen.queryByText('Hombre')).toBeNull();
    expect(screen.queryByLabelText('Fecha de nacimiento')).toBeNull();
    // Solo pide lo que falta (APP-05).
    expect(screen.getByText('Para seguir, di qué buscas.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Amistad'));
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeEnabled();
  });

  test('el género ya cambiado este mes se explica al guardar', async () => {
    mockServer({
      '/v1/citas/status': withProfile(),
      '/v1/citas/profile': [
        serverFailure(429, 'RATE_LIMITED', { 'Retry-After': String(20 * 86_400) }),
      ],
    });
    await renderRouter(routes(), { initialUrl: '/citas/perfil' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Hombre' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText(/^Aún no puedes cambiar el género/)).toBeTruthy();
    // Vuelve a estar el de antes: con el otro no se podría guardar nada más.
    expect(screen.getByRole('button', { name: 'Mujer' })).toBeSelected();
  });
});

describe('Lo que se ve y se entiende (auditoría de Citas, ronda 5)', () => {
  test('quien vuelve con el perfil retirado en otra cuenta lo sabe y puede escribir', async () => {
    mockServer({ '/v1/citas/status': [status({ removed: true, removedBefore: true })] });
    await renderRouter(routes(), { initialUrl: '/citas' });
    expect(
      await screen.findByText(/^El equipo de moderación retiró el perfil de una/),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ver la decisión' })).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Escribir a soporte' }));
    expect(screen).toHavePathname('/ayuda');
  });

  test('si el bloqueo falla tras denunciar, se repite desde ahí', async () => {
    const calls = mockServer({
      '/v1/citas/status': withProfile(),
      [LAIA_MATCH_PATH]: [LAIA_MATCH],
      '/v1/citas/reports': [{ id: LAIA.accountId }],
      '/v1/blocks': [serverFailure(500, 'INTERNAL'), {}],
    });
    await renderRouter(routes(), { initialUrl: `/citas/match/${LAIA.accountId}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Opciones de Laia' }));
    await fireEvent.press(await screen.findByText('Denunciar a Laia'));
    expect(await screen.findByText('Para enviarla, elige un motivo.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Estafa o pide dinero'));
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar denuncia' }));
    expect(await screen.findByText(new RegExp(`@${LAIA.username}`))).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Volver a intentar el bloqueo' }));
    expect(await screen.findByText(/^Laia no podrá verte ni escribirte en LUMEN/)).toBeTruthy();
    expect(calls.filter((c) => c.path === '/v1/citas/reports')).toHaveLength(1);
  });

  test('un teléfono en la profesión se señala en su campo y no deja seguir', async () => {
    mockServer({ '/v1/citas/status': withProfile() });
    await renderRouter(routes(), { initialUrl: '/citas/perfil' });
    await fireEvent.changeText(await screen.findByLabelText('Profesión'), 'Llama al 612345678');
    expect(screen.getByText(/^Quita «612345678»/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Continuar' })).toBeDisabled();
  });

  test('completar el perfil dice qué falta y abre el paso donde se añade', async () => {
    mockServer({
      '/v1/citas/status': [0, 1, 2, 3, 4].flatMap(withProfile),
      '/v1/citas/discover': discoverOf([]),
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    expect(await screen.findByText('Te falta: 3 fotos · 2 respuestas')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Completar mi perfil (50 %)' }));
    expect(await screen.findByText('Paso 2 de 3')).toBeTruthy();
  });

  test('mantener pulsado menos o más sigue hasta soltar o llegar al límite', async () => {
    mockServer({ '/v1/citas/status': withProfile() });
    await renderRouter(routes(), { initialUrl: '/citas/preferencias' });
    const less = await screen.findByRole('button', { name: 'Menos: Distancia máxima' });
    await fireEvent(less, 'longPress');
    // Dentro de un mismo `act` no se vuelve a pintar entre un paso y otro.
    for (let i = 0; i < 2; i++) await settled();
    await fireEvent(less, 'pressOut');
    const distance = () => screen.getByLabelText('Distancia máxima').props.accessibilityValue.now;
    const reached = distance();
    expect(reached).toBe(20);
    await settled();
    expect(distance()).toBe(reached);
  });

  test('una lista de matches pedida antes de deshacer uno no lo devuelve', async () => {
    let answer: (ids: MatchIds) => void = () => {};
    const late = new Promise<MatchIds>((resolve) => (answer = resolve));
    const ids = jest
      .spyOn(citasApi, 'matchIds')
      .mockReturnValueOnce(late)
      .mockResolvedValue({ accountIds: [], suspended: [] });
    const asked = loadMatchIds();
    forgetMatch(LAIA.accountId);
    answer({ accountIds: [LAIA.accountId], suspended: [] });
    expect((await asked).accountIds).toEqual([]);
    expect(ids).toHaveBeenCalledTimes(2);
    ids.mockRestore();
  });
});

describe('Producto (auditoría de Citas, ronda 6)', () => {
  const widest = {
    interestedIn: ['mujer', 'hombre', 'no-binario'] as const,
    ageMin: 18,
    ageMax: 99,
    maxDistanceKm: 160,
    expandRange: true,
    intentions: [],
  };

  test('si ya se busca sin límites, no se propone ampliar (MEJ-02)', async () => {
    const wide = () =>
      status({
        profile: PROFILE,
        preferences: { ...widest, interestedIn: [...widest.interestedIn] },
      });
    mockServer({
      '/v1/citas/status': [wide(), wide(), wide(), wide()],
      '/v1/citas/discover': discoverOf([]),
      '/v1/citas/matches': matchesOf([]),
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    expect(
      await screen.findByText(/^Ya buscas con las edades y la distancia al máximo/),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Cambiar preferencias' })).toBeNull();
  });

  test('con «solo amistad» puesto sí queda algo que ampliar: no se culpa a la distancia (AVI-05)', async () => {
    const friends = () =>
      status({
        profile: { ...PROFILE, intention: 'amistad' },
        preferences: {
          ...widest,
          interestedIn: [...widest.interestedIn],
          intentions: ['amistad'],
        },
      });
    mockServer({
      '/v1/citas/status': [friends(), friends(), friends(), friends()],
      '/v1/citas/discover': discoverOf([]),
      '/v1/citas/matches': matchesOf([]),
    });
    await renderRouter(routes(), { initialUrl: '/citas' });
    expect(await screen.findByRole('button', { name: 'Cambiar preferencias' })).toBeTruthy();
    expect(screen.queryByText(/^Ya buscas con las edades y la distancia al máximo/)).toBeNull();
  });

  test('quien busca amistad puede ver solo a quien busca lo mismo, sin plan (MEJ-11)', async () => {
    const calls = mockServer({
      '/v1/citas/status': [status({ profile: { ...PROFILE, intention: 'amistad' } })],
    });
    await renderRouter(routes(), { initialUrl: '/citas/preferencias' });
    const name = 'Ver solo a quien también busca amistad';
    await fireEvent.press(await screen.findByRole('switch', { name }));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(bodiesOf(calls, '/v1/citas/preferences')).toMatchObject([{ intentions: ['amistad'] }]),
    );
  });

  test('con una medida del equipo no se vende ningún plan (INT-08)', async () => {
    compileWith();
    mockServer({
      '/v1/citas/status': [
        status({ profile: PROFILE, restricted: true, plan: 'plus', ownPlan: 'plus' }),
      ],
    });
    await renderRouter(routes(), { initialUrl: '/citas/planes' });
    expect(await screen.findByRole('button', { name: 'Dejar mi plan de Citas' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Elegir Premium' })).toBeNull();
  });

  test('si el plan ya se compró en otro móvil, no se paga otra vez (INT-11)', async () => {
    compileWith();
    const calls = mockServer({
      '/v1/citas/status': [
        status({ profile: PROFILE }),
        status({ profile: PROFILE, plan: 'plus', ownPlan: 'plus' }),
        status({ profile: PROFILE, plan: 'plus', ownPlan: 'plus' }),
      ],
    });
    await renderRouter(routes(), { initialUrl: '/citas/planes' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Elegir Plus' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Confirmar compra' }));
    expect(await screen.findByRole('button', { name: 'Elegir Gratis' })).toBeTruthy();
    expect(bodiesOf(calls, '/v1/citas/plan')).toEqual([]);
  });
});
