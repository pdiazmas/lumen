import type { Home, Notice, Notices, PublicProfile } from '@lumen/contracts';
import { compileWith } from '@/testing/pillars';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { noticeTarget } from '@/center/text';
import { mockServer, routes, serverFailure, signedIn } from '@/testing/router';
import { page, post } from '@/testing/socialFixtures';

const person = (username: string, displayName: string): PublicProfile => ({
  accountId: `01900000-0000-7000-8000-00000000000${username.length}`,
  username,
  displayName,
  verified: true,
});
const LAIA = person('laiagiro', 'Laia Giró');
const CARLA = person('carlapuig', 'Carla Puig');
const JORDI = person('jordimas', 'Jordi Mas');

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

const notice = (change: Partial<Notice> & Pick<Notice, 'kind'>): Notice => ({
  id: `${change.kind}:${change.at ?? ''}`,
  topic: change.kind.split('.')[0] as Notice['topic'],
  actors: [],
  others: 0,
  ref: null,
  detail: null,
  at: minutesAgo(5),
  ...change,
});

beforeEach(signedIn);

describe('Inicio unificado (TRV-02)', () => {
  test('enseña las novedades de los pilares, las publicaciones y un punto si hay avisos sin ver', async () => {
    const home: Home = {
      items: [
        {
          topic: 'citas',
          kind: 'citas.matches',
          actors: [LAIA, CARLA],
          count: 2,
          at: minutesAgo(3),
        },
        { topic: 'social', kind: 'social.posts', actors: [JORDI], count: 3, at: minutesAgo(12) },
      ],
      unread: 4,
    };
    mockServer({ '/v1/home': [home, home], '/v1/social/feed': [page([post()])] });
    await renderRouter(routes(), { initialUrl: '/inicio' });
    // La tarjeta de Citas y, debajo, «Para ti» con sus publicaciones dentro de la propia página.
    expect(await screen.findByText('2 matches nuevos')).toBeTruthy();
    expect(screen.getByText('También les gustas a Laia y Carla')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Ver más en Social' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Publicaciones en Seu Vella, Lleida' })).toBeTruthy();
    // Con «Para ti» en la página, el resumen de Social sobra.
    expect(screen.queryByText('Jordi ha publicado')).toBeNull();
    expect(screen.getByRole('button', { name: 'Notificaciones, 4 sin ver' })).toBeTruthy();
    expect(screen.getByTestId('icon-button-dot')).toBeTruthy();
    await fireEvent.press(screen.getByText('2 matches nuevos'));
    expect(screen).toHavePathname('/citas/matches');
  });

  test('«Para ti» se ve dentro de Inicio: tirar del final no abre nada y el botón lleva a Social', async () => {
    mockServer({
      '/v1/home': [
        { items: [], unread: 0 },
        { items: [], unread: 0 },
      ],
      '/v1/social/feed': [page([post()]), page([post()])],
      [`/v1/social/posts/${post().id}/like`]: [{ liked: true, likes: 129 }],
    });
    await renderRouter(routes(), { initialUrl: '/inicio' });
    const more = await screen.findByRole('button', { name: 'Ver más en Social' });
    const end = {
      nativeEvent: {
        contentOffset: { y: 660 },
        layoutMeasurement: { height: 800 },
        contentSize: { height: 1400 },
      },
    };
    await fireEvent.scroll(more, end);
    await fireEvent(more, 'scrollEndDrag', end);
    expect(screen).toHavePathname('/inicio');
    // Las publicaciones se usan ahí mismo.
    await fireEvent.press(screen.getByRole('button', { name: 'Me gusta', selected: false }));
    expect(await screen.findByRole('button', { name: 'Me gusta', selected: true })).toBeTruthy();
    await fireEvent.press(more);
    expect(screen).toHavePathname('/social');
  });

  test('si Inicio no carga, lo dice y deja reintentar (ROB-56)', async () => {
    const failure = serverFailure(500, 'INTERNAL');
    mockServer({ '/v1/home': [failure, failure, failure] });
    await renderRouter(routes(), { initialUrl: '/inicio' });
    expect(await screen.findByText('No se ha podido cargar')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();
  });

  test('sin publicaciones, las tarjetas de los pilares siguen ahí', async () => {
    const home: Home = {
      items: [{ topic: 'citas', kind: 'citas.likes', actors: [], count: 2, at: minutesAgo(3) }],
      unread: 0,
    };
    mockServer({ '/v1/home': [home, home], '/v1/social/feed': [page([])] });
    await renderRouter(routes(), { initialUrl: '/inicio' });
    expect(await screen.findByText('2 personas te han dado like')).toBeTruthy();
    expect(screen.queryByText('Para empezar')).toBeNull();
  });

  test('primero va lo más importante de Banco y de Comida, y debajo Social', async () => {
    compileWith();
    const order = {
      id: '01900000-0000-7000-8000-0000000004c1',
      restaurantId: '01900000-0000-7000-8000-0000000004a1',
      restaurantName: 'Can Segre',
      mode: 'recoger',
      status: 'entregado',
      items: [],
      address: '',
      instructions: '',
      contactless: false,
      subtotalCents: 2900,
      deliveryFeeCents: 0,
      totalCents: 2900,
      refundedCents: 0,
      acceptedAt: minutesAgo(90),
      readyAt: minutesAgo(70),
      etaAt: minutesAgo(70),
      cancellation: { allowed: false, refundCents: 0 },
      issue: null,
      canReport: false,
      rejected: false,
      courier: null,
      groupId: null,
      createdAt: minutesAgo(92),
    };
    const status = {
      verified: true,
      sandbox: true,
      account: {
        iban: 'ES1299990001001234564417',
        balanceCents: 24_860,
        weekDeltaCents: 0,
        openedAt: minutesAgo(900),
      },
    };
    mockServer({
      '/v1/home': [
        { items: [], unread: 0 },
        { items: [], unread: 0 },
      ],
      '/v1/banco/account': [status, status],
      '/v1/comida/orders': [{ orders: [order] }, { orders: [order] }],
      '/v1/social/feed': [page([post()])],
    });
    await renderRouter(routes(), { initialUrl: '/inicio' });
    expect(await screen.findByText('248,60 €')).toBeTruthy();
    expect(await screen.findByText('Tu último pedido fue en Can Segre.')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Ver más en Social' })).toBeTruthy();
    expect(screen.queryByText('Para empezar')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Repetir pedido' }));
    expect(screen).toHavePathname('/comida/carrito');
  });

  test('sin cuenta de Banco invita a abrirla; si un pilar no responde, su tarjeta no sale', async () => {
    compileWith();
    mockServer({
      '/v1/home': [
        { items: [], unread: 0 },
        { items: [], unread: 0 },
      ],
      '/v1/banco/account': [
        { verified: true, sandbox: true, account: null },
        { verified: true, sandbox: true, account: null },
      ],
      '/v1/social/feed': [page([])],
    });
    await renderRouter(routes(), { initialUrl: '/inicio' });
    await fireEvent.press(await screen.findByText('Abre tu cuenta de Banco'));
    expect(screen).toHavePathname('/banco');
    expect(screen.queryByText('¿Qué te apetece hoy?')).toBeNull();
  });

  test('con solo Social y nada destacado, accesos a los pilares para empezar', async () => {
    compileWith('social');
    mockServer({
      '/v1/home': [
        { items: [], unread: 0 },
        { items: [], unread: 0 },
      ],
      '/v1/social/feed': [page([])],
    });
    await renderRouter(routes(), { initialUrl: '/inicio' });
    expect(await screen.findByText('Para empezar')).toBeTruthy();
    expect(screen.getByText('Publica, comparte historias y chatea')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Notificaciones' })).toBeTruthy();
  });
});

describe('Centro de avisos (TRV-04)', () => {
  const notices: Notices = {
    notices: [
      notice({ kind: 'citas.match', actors: [CARLA], ref: CARLA.accountId, at: minutesAgo(0) }),
      notice({
        kind: 'social.like',
        actors: [LAIA],
        others: 2,
        ref: '01900000-0000-7000-8000-0000000000aa',
        at: minutesAgo(0),
      }),
      notice({ kind: 'seguridad.session', ref: 's1', detail: 'MacBook Air', at: daysAgo(3) }),
    ],
    unread: 2,
  };

  test('agrupa los avisos por día, los marca como vistos y filtra por pilar', async () => {
    const calls = mockServer({ '/v1/notices': [notices, notices] });
    await renderRouter(routes(), { initialUrl: '/notificaciones' });
    expect(await screen.findByText('Nuevo match con Carla')).toBeTruthy();
    expect(screen.getByText('A Laia y 2 más les gusta tu publicación')).toBeTruthy();
    expect(screen.getByText('Sesión nueva en MacBook Air')).toBeTruthy();
    expect(screen.getByText('Hoy')).toBeTruthy();
    expect(screen.getByText('Antes')).toBeTruthy();
    await waitFor(() => expect(calls.some((c) => c.path === '/v1/notices/seen')).toBe(true));

    await fireEvent.press(screen.getByRole('button', { name: 'Seguridad' }));
    expect(screen.queryByText('Nuevo match con Carla')).toBeNull();
    expect(screen.getByText('Sesión nueva en MacBook Air')).toBeTruthy();
  });

  test('tocar un aviso lleva a lo que avisa', async () => {
    mockServer({ '/v1/notices': [notices, notices] });
    await renderRouter(routes(), { initialUrl: '/notificaciones' });
    await fireEvent.press(await screen.findByText('Sesión nueva en MacBook Air'));
    expect(screen).toHavePathname('/seguridad/sesiones');
  });

  test('un comentario abre la publicación por los comentarios', () => {
    const ref = '01900000-0000-7000-8000-0000000000aa';
    expect(noticeTarget(notice({ kind: 'social.comment', actors: [LAIA], ref }))).toEqual({
      pathname: '/social/publicacion/[id]',
      params: { id: ref, comentarios: '1' },
    });
  });

  test('sin avisos lo dice', async () => {
    const empty = { notices: [], unread: 0 };
    mockServer({ '/v1/notices': [empty, empty] });
    await renderRouter(routes(), { initialUrl: '/notificaciones' });
    expect(await screen.findByText('Sin avisos')).toBeTruthy();
  });
});

describe('Búsqueda global (TRV-05)', () => {
  /** Escribe `query` cuando nadie encuentra nada, `times` veces; `found` cambia lo que responde cada cual. */
  const search = async (query: string, times = 1, found: Parameters<typeof mockServer>[0] = {}) => {
    const empty = (reply: object) => Array.from({ length: times }, () => reply);
    const calls = mockServer({
      '/v1/directory': empty({ profiles: [] }),
      '/v1/trabajo/jobs': empty({ jobs: [] }),
      '/v1/comida/restaurants': empty({ restaurants: [] }),
      '/v1/tienda/products': empty({ products: [], nextPage: null }),
      ...found,
    });
    await renderRouter(routes(), { initialUrl: '/buscar' });
    await fireEvent.changeText(screen.getByLabelText('Buscar en LUMEN'), query);
    return calls;
  };

  test('antes de escribir dice qué se puede encontrar', async () => {
    await renderRouter(routes(), { initialUrl: '/buscar' });
    expect(screen.getByText('Encuentra personas, empleos, locales y productos')).toBeTruthy();
  });

  test('si nada coincide en personas, ofertas ni locales, lo dice una sola vez', async () => {
    await search('zzz');
    expect(await screen.findByText('Sin resultados')).toBeTruthy();
    expect(screen.queryByText('Nadie con ese nombre de usuario')).toBeNull();
  });

  test('si una búsqueda falla no dice «sin resultados» y deja reintentar (ROB-05)', async () => {
    compileWith();
    await search('zzz', 2, {
      '/v1/trabajo/jobs': [serverFailure(500, 'INTERNAL'), { jobs: [] }],
    });
    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    expect(screen.queryByText('Sin resultados')).toBeNull();
    await fireEvent.press(retry);
    expect(await screen.findByText('Sin resultados')).toBeTruthy();
  });

  test.each([
    ['borrar cuenta', 'Centro de privacidad'],
    ['contraseña', 'Seguridad'],
    ['modo oscuro', 'Idioma y apariencia'],
  ])(
    '«%s» lleva a su pantalla de ajustes, aunque no se llame así (R7-05)',
    async (query, title) => {
      await search(query);
      expect(await screen.findByText(title)).toBeTruthy();
    },
  );

  test('busca personas, ofertas y locales, y abre el perfil de Social', async () => {
    compileWith();
    const calls = await search('laia', 1, { '/v1/directory': [{ profiles: [LAIA] }] });
    await fireEvent.press(await screen.findByText('Laia Giró'));
    expect(calls.find((c) => c.path === '/v1/directory')).toMatchObject({ query: '?q=laia' });
    // El mismo texto se busca también en Trabajo y en Comida.
    expect(calls.map((c) => c.path)).toEqual(
      expect.arrayContaining(['/v1/trabajo/jobs', '/v1/comida/restaurants']),
    );
    expect(screen).toHavePathname('/social/perfil/laiagiro');
  });

  test('encuentra también las partes de la app, sin tildes', async () => {
    await search('notifica');
    expect(await screen.findByText('En LUMEN')).toBeTruthy();
    expect(screen.queryByText('Sin resultados')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Buscar en LUMEN'), 'camara lenta');
    expect(screen.queryByText('En LUMEN')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Buscar en LUMEN'), 'accesib');
    await fireEvent.press(await screen.findByText('Accesibilidad'));
    expect(screen).toHavePathname('/ajustes/accesibilidad');
  });

  test('una letra, con @ o sin él, todavía no busca y sigue la pista', async () => {
    await search('@l');
    expect(screen.getByText('Encuentra personas, empleos, locales y productos')).toBeTruthy();
  });

  test('un nombre con apellido y tilde se busca entero, y lo imposible cuenta como «nadie»', async () => {
    const calls = await search('Laia Giró', 2, { '/v1/directory': [{ profiles: [LAIA] }] });
    expect(await screen.findByText('@laiagiro')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Buscar en LUMEN'), '#lab');
    expect(await screen.findByText('Sin resultados')).toBeTruthy();
    expect(calls.filter((c) => c.path === '/v1/directory')).toHaveLength(1);
  });

  test('sin la edad verificada, Trabajo no aporta nada: no es un fallo de conexión', async () => {
    await search('zzz', 1, { '/v1/trabajo/jobs': [serverFailure(403, 'FORBIDDEN')] });
    expect(await screen.findByText('Sin resultados')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Reintentar' })).toBeNull();
  });
});
