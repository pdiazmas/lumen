import type { Comment } from '@lumen/contracts';
import { mockServer, routes, serverFailure, signedIn, TEST_ACCOUNT } from '@/testing/router';
import { act, fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { JORDI, LAIA, page, post, POST_ID } from '@/testing/socialFixtures';
import { rest } from '@/pillars/social/PillComposer';

beforeEach(signedIn);

const POST = `/v1/social/posts/${POST_ID}`;
const COLLECTION = '01900000-0000-7000-8000-0000000000c1';
const comment = (id: string, over: Partial<Comment> = {}): Comment => ({
  id: `01900000-0000-7000-8000-0000000000${id}`,
  author: LAIA,
  body: 'Qué luz',
  createdAt: new Date().toISOString(),
  likes: 0,
  liked: false,
  canDelete: false,
  hidden: false,
  ...over,
});

describe('Fallos a la vista', () => {
  test('un me gusta que el servidor rechaza vuelve a como estaba y lo dice', async () => {
    mockServer({
      '/v1/social/feed': [page([post()])],
      [`${POST}/like`]: [serverFailure(500, 'INTERNAL')],
    });
    await renderRouter(routes(), { initialUrl: '/social' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Me gusta', selected: false }));
    expect(await screen.findByText('Algo ha ido mal. Inténtalo de nuevo.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Me gusta', selected: false })).toBeTruthy();
  });
});

describe('Respuestas que se pierden', () => {
  test('dos toques sin red en el corazón lo dejan como lo tiene el servidor', async () => {
    const lost = () => new TypeError('sin red');
    mockServer({
      '/v1/social/feed': [page([post()])],
      [`${POST}/like`]: [lost(), lost()],
    });
    await renderRouter(routes(), { initialUrl: '/social' });
    const heart = await screen.findByRole('button', { name: 'Me gusta', selected: false });
    await act(async () => {
      fireEvent.press(heart);
    });
    await fireEvent.press(await screen.findByRole('button', { name: 'Me gusta' }));
    expect(await screen.findByRole('button', { name: 'Me gusta', selected: false })).toBeTruthy();
  });

  test('borrar algo que ya no está sale bien: el primer intento llegó', async () => {
    const calls = mockServer({
      [POST]: [post({ own: true }), serverFailure(404, 'NOT_FOUND')],
      [`${POST}/comments`]: [{ comments: [], next: null }],
    });
    await renderRouter(routes(), { initialUrl: `/social/publicacion/${POST_ID}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Más' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Borrar publicación' }));
    await fireEvent.press(
      (await screen.findAllByRole('button', { name: 'Borrar publicación' })).at(-1)!,
    );
    await waitFor(() => expect(calls.filter((c) => c.path === POST)).toHaveLength(2));
    await waitFor(() => expect(screen.queryByText(/^Algo ha ido mal/)).toBeNull());
    expect(screen).not.toHavePathname(`/social/publicacion/${POST_ID}`);
  });

  test('si no llega la página siguiente de Reels, se dice y se puede repetir', async () => {
    // Con otro id: la de siempre la borra una prueba anterior y ya no sale en ninguna lista.
    const reel = post({ id: POST_ID.replace(/.$/, '9'), reel: true });
    const calls = mockServer({
      '/v1/social/reels': [{ ...page([reel]), next: 'mas' }, serverFailure(500, 'INTERNAL')],
    });
    await renderRouter(routes(), { initialUrl: '/social/reels' });
    const end = {
      nativeEvent: {
        contentOffset: { y: 600 },
        layoutMeasurement: { height: 800 },
        contentSize: { height: 1400 },
      },
    };
    const shown = await screen.findByText('jordimas');
    await fireEvent(shown, 'contentSizeChange', 400, 1400);
    await fireEvent.scroll(shown, end);
    await fireEvent.press(await screen.findByRole('button', { name: 'Reintentar' }));
    await waitFor(() => expect(calls.filter((c) => c.path === '/v1/social/reels')).toHaveLength(3));
  });

  test('lo que se escribe mientras se envía no se borra', () => {
    expect(rest('Hola ', 'Hola')).toBe('');
    expect(rest('Hola y más', 'Hola')).toBe('Hola y más');
  });
});

describe('Comentarios con varias páginas (SOC-17)', () => {
  test('el que se envía sale aunque falten páginas, y el me gusta cambia su recuento', async () => {
    const mine = comment('d2', { body: 'El mío', canDelete: true });
    mockServer({
      [POST]: [post({ comments: 60 }), post({ comments: 61 })],
      [`${POST}/comments`]: [{ comments: [comment('d1')], next: 'mas' }, mine],
    });
    await renderRouter(routes(), { initialUrl: `/social/publicacion/${POST_ID}` });
    expect(await screen.findByText('Qué luz')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Añade un comentario'), 'El mío');
    await fireEvent.press(screen.getByRole('button', { name: 'Publicar' }));
    expect(await screen.findByText('El mío')).toBeTruthy();
    expect(screen.getByText('Qué luz')).toBeTruthy();

    const [like] = screen.getAllByRole('button', { name: /^Me gusta el comentario de/ });
    await fireEvent.press(like!);
    expect(await screen.findByText('1 me gusta')).toBeTruthy();
  });
});

describe('Guardados (SOC-17)', () => {
  test('una colección se abre en su sitio y se puede borrar', async () => {
    const saved = {
      all: { count: 1, cover: null },
      collections: [{ id: COLLECTION, name: 'Rutas', count: 1, cover: null }],
    };
    const calls = mockServer({
      '/v1/social/saved': [saved, saved, saved],
      '/v1/social/saved/posts': [page([post()])],
    });
    await renderRouter(routes(), { initialUrl: '/social/guardados' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Rutas · 1' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Borrar colección' }));
    expect(calls.some((c) => c.path.startsWith('/v1/social/collections'))).toBe(false);
    await fireEvent.press(
      (await screen.findAllByRole('button', { name: 'Borrar colección' })).at(-1)!,
    );
    await waitFor(() =>
      expect(calls.some((c) => c.path === `/v1/social/collections/${COLLECTION}`)).toBe(true),
    );
    expect(await screen.findByRole('button', { name: 'Rutas · 1' })).toBeTruthy();
  });
});

describe('Listas de personas (SOC-02)', () => {
  test('buscar pregunta al servidor: la lista puede tener más de una página', async () => {
    const path = `/v1/social/profiles/${TEST_ACCOUNT.id}/followers`;
    const calls = mockServer({
      [path]: [
        { people: [{ ...LAIA, following: 'none', private: false }], next: 'mas' },
        { people: [{ ...JORDI, following: 'none', private: false }], next: null },
      ],
    });
    await renderRouter(routes(), { initialUrl: `/social/personas/${TEST_ACCOUNT.id}` });
    await fireEvent.changeText(await screen.findByLabelText('Buscar'), '@jordi');
    expect(await screen.findByText('Jordi Mas')).toBeTruthy();
    expect(calls.filter((c) => c.path === path).at(-1)?.query).toBe('?q=jordi');
  });
});
