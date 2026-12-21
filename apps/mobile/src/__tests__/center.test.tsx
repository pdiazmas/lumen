import type { Home, Notice, Notices, PublicProfile } from '@lumen/contracts';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { noticeTarget } from '@/center/text';
import { mockServer, routes, signedIn } from '@/testing/router';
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
  test('es un feed con lo de todos los pilares y un punto si hay avisos sin ver', async () => {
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
    // La publicación de Social y, debajo, la tarjeta de Citas.
    expect(await screen.findByText('2 matches nuevos')).toBeTruthy();
    expect(screen.getByText('Laia y Carla y tú os habéis gustado')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Publicaciones en Seu Vella, Lleida' })).toBeTruthy();
    // Con las publicaciones en el feed, el resumen de Social sobra.
    expect(screen.queryByText('Jordi ha publicado')).toBeNull();
    expect(screen.getByRole('button', { name: 'Notificaciones, 4 sin ver' })).toBeTruthy();
    expect(screen.getByTestId('icon-button-dot')).toBeTruthy();
    await fireEvent.press(screen.getByText('2 matches nuevos'));
    expect(screen).toHavePathname('/citas/matches');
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

  test('sin nada destacado, accesos a los pilares para empezar', async () => {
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
  test('busca personas y abre su perfil de Social', async () => {
    const calls = mockServer({ '/v1/directory': [{ profiles: [LAIA] }] });
    await renderRouter(routes(), { initialUrl: '/buscar' });
    await fireEvent.changeText(
      screen.getByLabelText('Busca personas por nombre o @usuario'),
      'laia',
    );
    await fireEvent.press(await screen.findByText('Laia Giró'));
    expect(calls[0]).toMatchObject({ path: '/v1/directory', query: '?q=laia' });
    expect(screen).toHavePathname('/social/perfil/laiagiro');
  });
});
