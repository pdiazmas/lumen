import type { SocialProfile } from '@lumen/contracts';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { mockServer, routes, signedIn, TEST_ACCOUNT } from '@/testing/router';

const LAIA = '01900000-0000-7000-8000-000000000002';
const JORDI = '01900000-0000-7000-8000-000000000003';

const profile = (change: Partial<SocialProfile> = {}): SocialProfile => ({
  accountId: TEST_ACCOUNT.id,
  username: 'martasoler',
  displayName: 'Marta Soler',
  verified: false,
  bio: 'Lleida. Fotos, cocina y montaña.',
  link: 'https://lumen.app/martasoler',
  photo: null,
  private: false,
  showVerified: true,
  aiAccount: false,
  counts: { posts: 0, followers: 842, following: 310 },
  relation: { following: 'none', followsYou: false },
  mutuals: { names: [], others: 0 },
  locked: false,
  own: true,
  ...change,
});
const jordi = profile({
  accountId: JORDI,
  username: 'jordimas',
  displayName: 'Jordi Mas',
  bio: 'Arquitecto. Lleida y Pirineo.',
  link: null,
  own: false,
  mutuals: { names: ['Laia Giró'], others: 12 },
});
const person = (accountId: string, username: string, displayName: string, following = 'none') => ({
  accountId,
  username,
  displayName,
  verified: false,
  photo: null,
  following,
  private: false,
});

beforeEach(signedIn);

describe('Perfil social (SOC-01)', () => {
  test('el perfil propio muestra recuentos, biografía y enlace, y se edita', async () => {
    const calls = mockServer({
      '/v1/social/profile': [
        profile(),
        profile(),
        profile({ bio: 'Montaña' }),
        profile({ bio: 'Montaña' }),
      ],
      [`/v1/social/profiles/${TEST_ACCOUNT.id}/posts`]: [{ posts: [], next: null }],
    });
    await renderRouter(routes(), { initialUrl: '/social/perfil' });
    expect(await screen.findByText('Lleida. Fotos, cocina y montaña.')).toBeTruthy();
    expect(screen.getByText('lumen.app/martasoler')).toBeTruthy();
    expect(screen.getByRole('button', { name: '842 seguidores' })).toBeTruthy();
    expect(screen.getByText('Aún no hay publicaciones')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Editar perfil' }));
    const bio = await screen.findByLabelText('Biografía');
    await fireEvent.changeText(bio, 'Montaña');
    await fireEvent.changeText(screen.getByLabelText('Enlace'), 'http://inseguro.test');
    expect(screen.getByText('Escribe una dirección que empiece por https://')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Enlace'), '');
    await fireEvent.press(screen.getByRole('switch', { name: /Cuenta privada/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.body)?.body).toEqual({
        displayName: 'Marta Soler',
        bio: 'Montaña',
        link: null,
        private: true,
        showVerified: true,
        aiAccount: false,
      }),
    );
  });

  test('el perfil ajeno muestra a quién conoces, se sigue y abre el chat', async () => {
    const calls = mockServer({
      '/v1/social/profiles/jordimas': [jordi, jordi, jordi],
      [`/v1/social/follows/${JORDI}`]: [{ following: 'following' }],
    });
    await renderRouter(routes(), { initialUrl: '/social/perfil/jordimas' });
    expect(
      await screen.findByText('Entre sus seguidores: Laia Giró y 12 personas más'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Seguir' }));
    expect(await screen.findByRole('button', { name: 'Siguiendo' })).toBeTruthy();
    expect(calls.some((c) => c.path === `/v1/social/follows/${JORDI}`)).toBe(true);
  });

  test('una cuenta privada que no sigues no enseña su contenido', async () => {
    const locked = { ...jordi, private: true, locked: true };
    mockServer({ '/v1/social/profiles/jordimas': [locked, locked] });
    await renderRouter(routes(), { initialUrl: '/social/perfil/jordimas' });
    expect(await screen.findByText('Esta cuenta es privada')).toBeTruthy();
    expect(screen.queryByText('Aún no hay publicaciones')).toBeNull();
    expect(screen.queryByRole('button', { name: /Seguidores/ })).toBeNull();
  });
});

describe('Seguidores y solicitudes (SOC-02)', () => {
  test('acepta una solicitud y elimina a un seguidor', async () => {
    const calls = mockServer({
      '/v1/social/follow-requests': [
        { people: [person(LAIA, 'laiagiro', 'Laia Giró')], next: null },
        { people: [], next: null },
      ],
      [`/v1/social/profiles/${TEST_ACCOUNT.id}/followers`]: [
        { people: [person(JORDI, 'jordimas', 'Jordi Mas')], next: null },
        { people: [], next: null },
      ],
    });
    await renderRouter(routes(), {
      initialUrl: `/social/personas/${TEST_ACCOUNT.id}?lista=solicitudes`,
    });
    expect(await screen.findByText('Laia Giró')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Aceptar, Laia Giró' }));
    expect(await screen.findByText('No hay solicitudes')).toBeTruthy();
    expect(calls.some((c) => c.path === `/v1/social/follow-requests/${LAIA}`)).toBe(true);

    await fireEvent.press(screen.getByRole('button', { name: 'Seguidores' }));
    expect(await screen.findByText('Jordi Mas')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Eliminar, Jordi Mas' }));
    // Un toque suelto no quita a nadie: se confirma.
    expect(calls.some((c) => c.path === `/v1/social/followers/${JORDI}`)).toBe(false);
    await fireEvent.press(await screen.findByRole('button', { name: 'Eliminar' }));
    expect(await screen.findByText('Sin seguidores todavía')).toBeTruthy();
    expect(calls.some((c) => c.path === `/v1/social/followers/${JORDI}`)).toBe(true);
  });
});

describe('Mejores amigos (SOC-03)', () => {
  test('buscar mira entre toda la gente que sigues, no solo las sugerencias', async () => {
    mockServer({
      '/v1/social/best-friends': [{ friends: [], suggestions: [] }],
      [`/v1/social/profiles/${TEST_ACCOUNT.id}/following`]: [
        { people: [], next: null },
        { people: [person(LAIA, 'laiagiro', 'Laia Giró')], next: null },
        { people: [], next: null },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/social/mejores-amigos' });
    await fireEvent.changeText(await screen.findByLabelText('Buscar'), 'laia');
    await fireEvent.press(await screen.findByText('Laia Giró'));
    await fireEvent.changeText(screen.getByLabelText('Buscar'), 'zzz');
    expect(await screen.findByText('Sin resultados')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Buscar'), '');
    expect(await screen.findByText('En la lista · 1')).toBeTruthy();
  });

  test('se añaden desde los sugeridos y se guarda la lista', async () => {
    const calls = mockServer({
      '/v1/social/best-friends': [
        {
          friends: [person(LAIA, 'laiagiro', 'Laia Giró')].map(
            ({ following: _f, private: _p, ...p }) => p,
          ),
          suggestions: [person(JORDI, 'jordimas', 'Jordi Mas')].map(
            ({ following: _f, private: _p, ...p }) => p,
          ),
        },
        { friends: [], suggestions: [] },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/social/mejores-amigos' });
    expect(await screen.findByText('En la lista · 1')).toBeTruthy();
    await fireEvent.press(screen.getByText('Jordi Mas'));
    expect(screen.getByText('En la lista · 2')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.body)?.body).toEqual({ accountIds: [LAIA, JORDI] }),
    );
  });
});
