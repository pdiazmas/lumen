import type { Activity, Story } from '@lumen/contracts';
import { AppState, type AppStateStatus } from 'react-native';
import { act, fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { shareToSocial } from '@/shell/shareToSocial';
import { usePreferences } from '@/state/preferences';
import { mockServer, serverFailure, routes, signedIn } from '@/testing/router';
import { JORDI, LAIA, page, photo, post, POST_ID } from '@/testing/socialFixtures';

jest.mock('@/pillars/social/photos', () => ({
  uploadVideo: jest.fn(async () => ({
    id: '01900000-0000-7000-8000-0000000000d1',
    kind: 'video',
    width: 1080,
    height: 1920,
    durationMs: 9000,
    subtitles: [],
    overlay: null,
  })),
  pickPhotos: jest.fn(async () => [
    { uri: 'file:///uno.jpg', width: 4000, height: 3000 },
    { uri: 'file:///dos.jpg', width: 3000, height: 4000 },
  ]),
  uploadPhoto: jest.fn(async (photo: { uri: string }) => ({
    id: photo.uri.includes('uno')
      ? '01900000-0000-7000-8000-0000000000a1'
      : '01900000-0000-7000-8000-0000000000a2',
    width: 2048,
    height: 1536,
  })),
}));

beforeEach(signedIn);

describe('Feed (SOC-11)', () => {
  test('enseña las publicaciones, da me gusta y cambia a «Siguiendo»', async () => {
    const calls = mockServer({
      '/v1/social/feed': [page([post()]), page([])],
      [`/v1/social/posts/${POST_ID}/like`]: [{ liked: true, likes: 129 }],
    });
    await renderRouter(routes(), { initialUrl: '/social' });
    expect((await screen.findAllByText('jordimas')).length).toBeGreaterThan(0);
    // El lugar es un enlace a lo publicado allí; el resto de la línea sigue al lado.
    expect(screen.getByRole('link', { name: 'Publicaciones en Seu Vella, Lleida' })).toBeTruthy();
    expect(screen.getByText('hace 12 min')).toBeTruthy();
    expect(screen.getByText('#SeuVella')).toBeTruthy();
    expect(screen.getByText('@laiagiro')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Me gusta', selected: false }));
    expect(await screen.findByText(/129 me gusta/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Me gusta', selected: true })).toBeTruthy();

    await fireEvent.press(screen.getByRole('tab', { name: 'Siguiendo' }));
    expect(await screen.findByText('Aún no hay nada por aquí')).toBeTruthy();
    expect(calls.filter((c) => c.path === '/v1/social/feed')).toHaveLength(2);
  });

  test('si el autor oculta los me gusta no se ve el recuento', async () => {
    mockServer({ '/v1/social/feed': [page([post({ likes: null, aiGenerated: true })])] });
    await renderRouter(routes(), { initialUrl: '/social' });
    expect(await screen.findByText('Creado con IA')).toBeTruthy();
    expect(screen.queryByText(/me gusta ·/)).toBeNull();
  });
});

describe('Publicación y comentarios (SOC-17)', () => {
  test('se comenta y se guarda en una colección', async () => {
    const comment = {
      id: '01900000-0000-7000-8000-0000000000d1',
      author: LAIA,
      body: 'Qué luz',
      createdAt: new Date().toISOString(),
      likes: 0,
      liked: false,
      canDelete: false,
      hidden: false,
    };
    const calls = mockServer({
      [`/v1/social/posts/${POST_ID}`]: [post(), post({ comments: 1 }), post({ comments: 1 })],
      [`/v1/social/posts/${POST_ID}/comments`]: [
        { comments: [], next: null },
        comment,
        { comments: [comment], next: null },
      ],
      '/v1/social/saved': [{ all: { count: 0, cover: null }, collections: [] }],
    });
    await renderRouter(routes(), { initialUrl: `/social/publicacion/${POST_ID}` });
    await fireEvent.changeText(await screen.findByLabelText('Añade un comentario'), 'Qué luz');
    await fireEvent.press(screen.getByRole('button', { name: 'Publicar' }));
    expect(await screen.findByText('Qué luz')).toBeTruthy();
    expect(calls.find((c) => c.body)?.body).toEqual({ body: 'Qué luz' });

    await fireEvent.press(screen.getByRole('button', { name: 'Guardar', selected: false }));
    await fireEvent.press(await screen.findByText('Todo'));
    await waitFor(() =>
      expect(calls.find((c) => c.path === `/v1/social/posts/${POST_ID}/save`)?.body).toEqual({
        collectionId: null,
      }),
    );
  });
});

describe('Nueva publicación (SOC-04)', () => {
  test('elige fotos, cambia el orden y publica con pie de foto', async () => {
    const calls = mockServer({ '/v1/social/posts': [post({ own: true })] });
    await renderRouter(routes(), { initialUrl: '/social/crear' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Elegir fotos' }));
    const second = await screen.findByRole('button', { name: 'Foto 2 de 2' });
    await fireEvent(second, 'longPress');
    expect(screen.getByText('Toca dónde quieres poner la foto 2.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Foto 1 de 2' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Siguiente' }));

    await fireEvent.changeText(await screen.findByLabelText('Pie de foto'), 'Lleida #Nadal');
    await fireEvent.changeText(screen.getByLabelText('Ubicación'), 'Seu Vella');
    await fireEvent.press(screen.getByRole('switch', { name: /Contenido creado con IA/ }));
    await fireEvent.press(screen.getByRole('button', { name: 'Compartir' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/social/posts')?.body).toEqual({
        mediaIds: ['01900000-0000-7000-8000-0000000000a2', '01900000-0000-7000-8000-0000000000a1'],
        alts: {},
        caption: 'Lleida #Nadal',
        location: 'Seu Vella',
        hideLikes: false,
        aiGenerated: true,
        music: null,
        lumenTag: null,
      }),
    );
  });

  test('desde la ficha de un restaurante se publica con su etiqueta, que se puede quitar (SOC-21)', async () => {
    const tag = { kind: 'restaurante' as const, id: '01900000-0000-7000-8000-0000000004c1' };
    const calls = mockServer({
      '/v1/social/posts': [post({ own: true, lumenTag: { ...tag, label: 'Can Segre' } })],
      [`/v1/social/posts/${POST_ID}`]: [
        post({ own: true, lumenTag: { ...tag, label: 'Can Segre' } }),
      ],
      [`/v1/social/posts/${POST_ID}/comments`]: [{ comments: [], next: null }],
    });
    await renderRouter(routes(), {
      initialUrl: `/social/crear?etiqueta=restaurante&etiquetaId=${tag.id}&etiquetaNombre=Can%20Segre`,
    });
    await fireEvent.press(await screen.findByRole('button', { name: 'Elegir fotos' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Siguiente' }));
    expect(await screen.findByText('Can Segre')).toBeTruthy();
    expect(screen.getByText('Restaurante')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Compartir' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/social/posts')?.body).toMatchObject({
        lumenTag: tag,
      }),
    );
    expect(await screen.findByRole('link', { name: 'Abrir Can Segre' })).toBeTruthy();
  });

  test('cerrar lo que se empezó desde otra pantalla vuelve a ella (R10B-02)', async () => {
    mockServer({ '/v1/social/hashtags/FiraDeNadal/posts': [page([])] });
    await renderRouter(routes(), { initialUrl: '/social/etiqueta/FiraDeNadal' });
    await act(() => shareToSocial({ kind: 'restaurante', id: POST_ID }, 'Can Segre'));
    expect(screen).toHavePathname('/social/crear');
    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar' }));
    expect(screen).toHavePathname('/social/etiqueta/FiraDeNadal');
  });
});

describe('Etiquetas y actividad (SOC-30)', () => {
  test('la página de una etiqueta enseña el recuento y se sigue', async () => {
    const calls = mockServer({
      '/v1/social/hashtags/FiraDeNadal': [
        { tag: 'firadenadal', posts: 1204, following: false },
        { tag: 'firadenadal', posts: 1204, following: true },
      ],
      '/v1/social/hashtags/FiraDeNadal/posts': [page([post()])],
    });
    await renderRouter(routes(), { initialUrl: '/social/etiqueta/FiraDeNadal' });
    expect(await screen.findByText('1204 publicaciones')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Seguir' }));
    expect(await screen.findByRole('button', { name: 'Siguiendo' })).toBeTruthy();
    expect(calls.some((c) => c.path === '/v1/social/hashtags/FiraDeNadal/follow')).toBe(true);
  });

  test('la actividad agrupa me gusta, menciones y solicitudes', async () => {
    const now = new Date().toISOString();
    const activity: Activity = {
      requests: [{ ...LAIA, following: 'none', private: false }],
      items: [
        { kind: 'like', postId: POST_ID, cover: null, actors: [LAIA], others: 12, at: now },
        {
          kind: 'mention',
          postId: POST_ID,
          storyId: null,
          actor: JORDI,
          text: 'Con @martasoler',
          at: now,
        },
      ],
    };
    const calls = mockServer({
      // Se carga al abrir la pantalla y otra vez tras aceptar.
      '/v1/social/activity': [activity, { requests: [], items: activity.items }],
    });
    await renderRouter(routes(), { initialUrl: '/social/actividad' });
    expect(await screen.findByText('A Laia Giró y 12 más les gusta tu publicación')).toBeTruthy();
    expect(screen.getByText('Jordi Mas te ha mencionado')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /^Aceptar, / }));
    await waitFor(() => expect(screen.queryByText('Solicitudes de seguimiento')).toBeNull());
    expect(calls.some((c) => c.path === `/v1/social/follow-requests/${LAIA.accountId}`)).toBe(true);
    // El filtro por tipo deja solo lo de ese tipo.
    await fireEvent.press(screen.getByRole('button', { name: 'Menciones' }));
    expect(screen.queryByText('A Laia Giró y 12 más les gusta tu publicación')).toBeNull();
    expect(screen.getByText('Jordi Mas te ha mencionado')).toBeTruthy();
  });
});

const ME = {
  accountId: '01900000-0000-7000-8000-000000000001',
  username: 'martasoler',
  displayName: null,
  verified: false,
  photo: null,
};
const ID = (n: number) => `01900000-0000-7000-8000-0000000001${String(n).padStart(2, '0')}`;

const story = (n: number, change: Partial<Story> = {}): Story => ({
  id: ID(n),
  author: LAIA,
  media: photo(ID(50 + n), 1080, 1920),
  audience: 'todos',
  stickers: [],
  createdAt: new Date(Date.now() - 3 * 3600_000).toISOString(),
  expiresAt: new Date(Date.now() + 21 * 3600_000).toISOString(),
  seen: false,
  own: false,
  poll: null,
  ...change,
});
const POLL = {
  kind: 'encuesta' as const,
  question: '¿Sushi o pizza?',
  options: ['Sushi', 'Pizza'],
};

describe('Historias (SOC-08)', () => {
  test('la fila del feed abre las historias, se vota y se avanza tocando', async () => {
    const first = story(1, {
      audience: 'mejores-amigos',
      stickers: [POLL],
      poll: { votes: null, voted: null },
    });
    const ring = { author: LAIA, stories: [first, story(2)], seen: false };
    const calls = mockServer({
      '/v1/social/stories/tray': [{ rings: [ring] }, { rings: [ring] }],
      [`/v1/social/profiles/${LAIA.accountId}/stories`]: [{ stories: ring.stories }],
      [`/v1/social/stories/${ID(1)}/poll`]: [
        { ...first, seen: true, poll: { votes: [3, 1], voted: 0 } },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/social' });
    expect(await screen.findByRole('button', { name: 'Tu historia, añadir' })).toBeTruthy();
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Historia de Laia Giró, sin ver' }),
    );

    expect(await screen.findByRole('header', { name: 'Historia de Laia Giró' })).toBeTruthy();
    expect(screen.getByLabelText('Paso 1 de 2')).toBeTruthy();
    expect(screen.getByText('hace 3 h · Mejores amigos')).toBeTruthy();
    await waitFor(() =>
      expect(calls.some((c) => c.path === `/v1/social/stories/${ID(1)}/view`)).toBe(true),
    );
    await fireEvent.press(screen.getByRole('button', { name: 'Sushi' }));
    expect(await screen.findByText('Sushi · 75 %')).toBeTruthy();
    expect(calls.find((c) => c.path.endsWith('/poll'))?.body).toEqual({ option: 0 });

    await fireEvent.press(screen.getByRole('button', { name: 'Historia siguiente' }));
    expect(screen.getByLabelText('Paso 2 de 2')).toBeTruthy();
  });

  test('tras la última historia de una cuenta siguen las de la siguiente, y al final se sale', async () => {
    const rings = [
      { author: LAIA, stories: [story(1)], seen: false },
      { author: JORDI, stories: [story(2, { author: JORDI })], seen: false },
    ];
    mockServer({
      '/v1/social/stories/tray': [{ rings }, { rings }],
      [`/v1/social/profiles/${LAIA.accountId}/stories`]: [{ stories: rings[0]!.stories }],
      [`/v1/social/profiles/${JORDI.accountId}/stories`]: [{ stories: rings[1]!.stories }],
    });
    await renderRouter(routes(), { initialUrl: `/social/historias?autor=${LAIA.accountId}` });
    expect(await screen.findByRole('header', { name: 'Historia de Laia Giró' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Historia siguiente' }));
    expect(await screen.findByRole('header', { name: 'Historia de Jordi Mas' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Historia siguiente' }));
    await waitFor(() => expect(screen).toHavePathname('/social'));
  });

  test('nueva historia con encuesta solo para mejores amigos', async () => {
    const calls = mockServer({ '/v1/social/stories': [story(3, { author: ME, own: true })] });
    await renderRouter(routes(), { initialUrl: '/social/nueva-historia' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Elegir foto' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Encuesta' }));
    await fireEvent.changeText(screen.getByLabelText('Pregunta de la encuesta'), '¿Sushi o pizza?');
    await fireEvent.changeText(screen.getByLabelText('Opción 1'), 'Sushi');
    await fireEvent.changeText(screen.getByLabelText('Opción 2'), 'Pizza');
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir' }));
    expect(await screen.findByText('¿Sushi o pizza?')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Mejores amigos' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/social/stories')?.body).toEqual({
        mediaId: '01900000-0000-7000-8000-0000000000a1',
        audience: 'mejores-amigos',
        stickers: [POLL],
      }),
    );
  });

  test('un enlace que no es https no se puede añadir', async () => {
    mockServer({});
    await renderRouter(routes(), { initialUrl: '/social/nueva-historia' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Elegir foto' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Enlace' }));
    await fireEvent.changeText(screen.getByLabelText('Enlace (https://…)'), 'http://x.test');
    await fireEvent.press(screen.getByRole('button', { name: 'Añadir' }));
    expect(await screen.findByText(/no empieza por https/)).toBeTruthy();
  });
});

describe('Destacadas (SOC-09)', () => {
  test('crear una destacada con historias propias', async () => {
    const mine = [story(4, { author: ME, own: true, seen: true })];
    const calls = mockServer({
      '/v1/social/stories/mine': [{ stories: mine }],
      '/v1/social/highlights': [
        { id: ID(90), title: 'Viajes', cover: mine[0]!.media.id, count: 1, stories: mine },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/social/destacada' });
    await fireEvent.changeText(await screen.findByLabelText('Nombre de la destacada'), 'Viajes');
    await screen.findByLabelText('Nombre de la destacada');
    const unselected = (await screen.findAllByRole('button')).filter(
      (b) => b.props.accessibilityState?.selected === false,
    );
    await fireEvent.press(unselected[0]!);
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/social/highlights')?.body).toEqual({
        title: 'Viajes',
        storyIds: [ID(4)],
      }),
    );
  });
});

describe('Reels y editor de vídeo (SOC-05, SOC-06, SOC-31)', () => {
  beforeEach(() => usePreferences.setState({ dataSaver: false }));
  const VIDEO_ID = '01900000-0000-7000-8000-0000000000d1';
  const reel = post({
    reel: true,
    caption: 'Receta de coca de recapte en un minuto. #cuina',
    music: null,
    media: [
      {
        ...photo(VIDEO_ID, 1080, 1920),
        kind: 'video',
        durationMs: 9000,
        subtitles: [{ startMs: 0, endMs: 2000, text: 'Hola a todos' }],
      },
    ],
  });

  test('Reels enseña el vídeo con su sonido y se puede dar me gusta', async () => {
    const calls = mockServer({
      '/v1/social/reels': [page([reel])],
      [`/v1/social/posts/${POST_ID}/like`]: [{ liked: true, likes: 129 }],
    });
    await renderRouter(routes(), { initialUrl: '/social/reels' });
    expect(await screen.findByText('Sonido original · Jordi Mas')).toBeTruthy();
    expect(screen.getByText('Hola a todos')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Me gusta', selected: false }));
    await waitFor(() =>
      expect(calls.some((c) => c.path === `/v1/social/posts/${POST_ID}/like`)).toBe(true),
    );
  });

  test('arriba se cambia de «Para ti» a los reels de quien sigo', async () => {
    const calls = mockServer({ '/v1/social/reels': [page([reel]), page([])] });
    await renderRouter(routes(), { initialUrl: '/social/reels' });
    expect(await screen.findByText('Sonido original · Jordi Mas')).toBeTruthy();
    await fireEvent.press(screen.getByRole('tab', { name: 'Siguiendo' }));
    await waitFor(() =>
      expect(calls.filter((c) => c.path === '/v1/social/reels').map((c) => c.query)).toEqual([
        '?scope=para-ti',
        '?scope=siguiendo',
      ]),
    );
    expect(screen.getByRole('tab', { name: 'Siguiendo', selected: true })).toBeTruthy();
  });

  test('con ahorro de datos el vídeo no se carga hasta pulsar reproducir (NFR-18)', async () => {
    const { useVideoPlayer } = require('expo-video');
    useVideoPlayer.mockClear();
    usePreferences.setState({ dataSaver: true });
    mockServer({ '/v1/social/reels': [page([reel])] });
    await renderRouter(routes(), { initialUrl: '/social/reels' });
    const play = await screen.findByRole('button', { name: 'Reproducir' });
    expect(useVideoPlayer).not.toHaveBeenCalled();
    await fireEvent.press(play);
    expect(await screen.findByText('Hola a todos')).toBeTruthy();
    expect(useVideoPlayer).toHaveBeenCalled();
  });

  test('un vídeo se para y se sigue con un botón, no solo tocándolo (NFR-13)', async () => {
    const { useVideoPlayer } = require('expo-video');
    const player = { play: jest.fn(), pause: jest.fn(), addListener: () => ({ remove() {} }) };
    useVideoPlayer.mockReturnValue(player);
    mockServer({ '/v1/social/reels': [page([reel])] });
    await renderRouter(routes(), { initialUrl: '/social/reels' });
    await waitFor(() => expect(player.play).toHaveBeenCalled());
    player.pause.mockClear();
    await fireEvent.press(screen.getByRole('button', { name: 'Pausar' }));
    expect(player.pause).toHaveBeenCalled();
    player.play.mockClear();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Reproducir' })[0]!);
    expect(player.play).toHaveBeenCalled();
  });

  test('al volver a la app, el vídeo que el sistema paró sigue solo', async () => {
    const { useVideoPlayer } = require('expo-video');
    const player = { play: jest.fn(), pause: jest.fn(), addListener: () => ({ remove() {} }) };
    useVideoPlayer.mockReturnValue(player);
    const listen = jest.spyOn(AppState, 'addEventListener');
    const go = (state: AppStateStatus) =>
      act(async () => {
        AppState.currentState = state;
        for (const [, tell] of listen.mock.calls) tell(state);
      });
    AppState.currentState = 'active';
    mockServer({ '/v1/social/reels': [page([reel])] });
    await renderRouter(routes(), { initialUrl: '/social/reels' });
    await waitFor(() => expect(player.play).toHaveBeenCalled());
    await go('background');
    player.play.mockClear();
    await go('active');
    expect(player.play).toHaveBeenCalled();
  });

  test('recortar, texto, música y filtro, y publicar el reel', async () => {
    const { setDraftVideo } = require('@/pillars/social/draft');
    const { uploadVideo } = require('@/pillars/social/photos');
    setDraftVideo({ uri: 'file:///reel.mov', durationMs: 10_000 });
    const calls = mockServer({ '/v1/social/posts': [reel] });
    await renderRouter(routes(), { initialUrl: '/social/editor-video' });
    expect(await screen.findByText('Vista previa · 0:10')).toBeTruthy();
    await fireEvent.press(screen.getAllByRole('button', { name: '+1 s' })[0]!);
    expect(screen.getByText('Vista previa · 0:09')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Texto' }));
    await fireEvent.changeText(screen.getByLabelText('Texto sobre el vídeo'), 'Coca de recapte');
    await fireEvent.press(screen.getByRole('button', { name: 'Música' }));
    await fireEvent.changeText(screen.getByLabelText('Canción'), 'Mediterráneo');
    await fireEvent.changeText(screen.getByLabelText('Artista'), 'Serrat');
    await fireEvent.press(screen.getByRole('button', { name: 'Filtros' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Mono' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Subtítulos' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Generar subtítulos' }));
    expect(await screen.findByText(/no puede reconocer la voz/)).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Siguiente' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Compartir' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/social/posts')?.body).toMatchObject({
        mediaIds: [VIDEO_ID],
        music: { title: 'Mediterráneo', artist: 'Serrat' },
      }),
    );
    expect(uploadVideo).toHaveBeenCalledWith(
      { uri: 'file:///reel.mov', durationMs: 10_000 },
      { filtro: 'mono', inicio: 1, fin: 10 },
    );
    expect(calls.find((c) => c.path.endsWith('/details'))?.body).toEqual({
      subtitles: [],
      overlay: 'Coca de recapte',
    });
  });

  test('si se corta al publicar, repetirlo no vuelve a subir ni a cambiar el vídeo', async () => {
    const { setDraftVideo } = require('@/pillars/social/draft');
    const { uploadVideo } = require('@/pillars/social/photos');
    uploadVideo.mockClear();
    setDraftVideo({ uri: 'file:///corte.mov', durationMs: 10_000 });
    const calls = mockServer({ '/v1/social/posts': [serverFailure(500, 'INTERNAL'), reel] });
    const sent = (end: string) => calls.filter((c) => c.path.endsWith(end)).length;
    await renderRouter(routes(), { initialUrl: '/social/publicar' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Compartir' }));
    await waitFor(() => expect(sent('/v1/social/posts')).toBe(1));
    await fireEvent.press(await screen.findByRole('button', { name: 'Compartir' }));
    await waitFor(() => expect(sent('/v1/social/posts')).toBe(2));
    expect(sent('/details')).toBe(1);
    expect(uploadVideo).toHaveBeenCalledTimes(1);
  });
});
