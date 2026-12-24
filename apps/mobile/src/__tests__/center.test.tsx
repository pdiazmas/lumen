import type { Home, Notice, Notices, PublicProfile } from '@lumen/contracts';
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
    // La tarjeta de Citas y, debajo, el asomo de «Para ti»: en Inicio no hay publicaciones sueltas.
    expect(await screen.findByText('2 matches nuevos')).toBeTruthy();
    expect(screen.getByText('Laia y Carla y tú os habéis gustado')).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Abrir Para ti' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Publicaciones en Seu Vella, Lleida' })).toBeNull();
    // Con «Para ti» a un gesto, el resumen de Social sobra.
    expect(screen.queryByText('Jordi ha publicado')).toBeNull();
    expect(screen.getByRole('button', { name: 'Notificaciones, 4 sin ver' })).toBeTruthy();
    expect(screen.getByTestId('icon-button-dot')).toBeTruthy();
    await fireEvent.press(screen.getByText('2 matches nuevos'));
    expect(screen).toHavePathname('/citas/matches');
  });

  test('«Para ti» se abre al tirar más allá del final, no al llegar, y deja apuntado lo mirado', async () => {
    const calls = mockServer({
      '/v1/home': [
        { items: [], unread: 0 },
        { items: [], unread: 0 },
      ],
      '/v1/social/feed': [page([post()]), page([post()])],
      [`/v1/social/posts/${post().id}/like`]: [{ liked: true, likes: 129 }],
    });
    await renderRouter(routes(), { initialUrl: '/inicio' });
    const peek = await screen.findByRole('button', { name: 'Abrir Para ti' });
    const scroll = (y: number) =>
      fireEvent.scroll(peek, {
        nativeEvent: {
          contentOffset: { y },
          layoutMeasurement: { height: 800 },
          contentSize: { height: 1400 },
        },
      });
    // Llegar al final de Inicio no abre nada: hace falta tirar un poco más, o tocar el botón.
    await scroll(600);
    expect(screen).toHavePathname('/inicio');
    await fireEvent(peek, 'scrollEndDrag', {
      nativeEvent: {
        contentOffset: { y: 660 },
        layoutMeasurement: { height: 800 },
        contentSize: { height: 1400 },
      },
    });
    expect(screen).toHavePathname('/social/para-ti');
    // Dos toques en la foto dan «me gusta».
    const photo = await screen.findByLabelText('Dos toques para dar me gusta');
    await fireEvent.press(photo);
    await fireEvent.press(photo);
    expect(await screen.findByRole('button', { name: 'Me gusta', selected: true })).toBeTruthy();
    // Al salir se manda cuánto se ha mirado, para las recomendaciones.
    await fireEvent.press(screen.getByRole('button', { name: 'Atrás' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/social/views')?.body).toMatchObject({
        views: [{ postId: post().id, completed: false }],
      }),
    );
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
    expect(await screen.findByRole('button', { name: 'Abrir Para ti' })).toBeTruthy();
    expect(screen.queryByText('Para empezar')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Repetir pedido' }));
    expect(screen).toHavePathname('/comida/carrito');
  });

  test('sin cuenta de Banco invita a abrirla; si un pilar no responde, su tarjeta no sale', async () => {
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
    process.env.EXPO_PUBLIC_LUMEN_PILLARS = 'social';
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
    delete process.env.EXPO_PUBLIC_LUMEN_PILLARS;
  });
});

describe('Centro de avisos (TRV-04)', () => {
  const notices: Notices = {
    notices: [
      notice({ kind: 'citas.match', actors: [CARLA], ref: CARLA.accountId, at: minutesAgo(2) }),
      notice({
        kind: 'social.like',
        actors: [LAIA],
        others: 2,
        ref: '01900000-0000-7000-8000-0000000000aa',
      }),
      notice({ kind: 'seguridad.session', detail: 'MacBook Air', at: daysAgo(3) }),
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
  test('si nada coincide en personas, ofertas ni locales, lo dice una sola vez', async () => {
    mockServer({
      '/v1/directory': [{ profiles: [] }],
      '/v1/trabajo/jobs': [{ jobs: [] }],
      '/v1/comida/restaurants': [{ restaurants: [] }],
    });
    await renderRouter(routes(), { initialUrl: '/buscar' });
    await fireEvent.changeText(screen.getByLabelText('Busca personas, ofertas y locales'), 'zzz');
    expect(await screen.findByText('Sin resultados')).toBeTruthy();
    expect(screen.queryByText('Nadie con ese nombre de usuario')).toBeNull();
  });

  test('busca personas, ofertas y locales, y abre el perfil de Social', async () => {
    const calls = mockServer({
      '/v1/directory': [{ profiles: [LAIA] }],
      '/v1/trabajo/jobs': [{ jobs: [] }],
      '/v1/comida/restaurants': [{ restaurants: [] }],
    });
    await renderRouter(routes(), { initialUrl: '/buscar' });
    await fireEvent.changeText(screen.getByLabelText('Busca personas, ofertas y locales'), 'laia');
    await fireEvent.press(await screen.findByText('Laia Giró'));
    expect(calls.find((c) => c.path === '/v1/directory')).toMatchObject({ query: '?q=laia' });
    // El mismo texto se busca también en Trabajo y en Comida.
    expect(calls.map((c) => c.path)).toEqual(
      expect.arrayContaining(['/v1/trabajo/jobs', '/v1/comida/restaurants']),
    );
    expect(screen).toHavePathname('/social/perfil/laiagiro');
  });
});
