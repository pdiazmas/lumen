import { SAFETY_DEFAULTS, type Post, type SafetyOverview } from '@lumen/contracts';
import { controlsApi } from '@/pillars/social/api';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { mockServer, routes, signedIn, TEST_ACCOUNT } from '@/testing/router';
import { JORDI, LAIA, page, post, POST_ID } from '@/testing/socialFixtures';

const POST_PATH = `/v1/social/posts/${POST_ID}`;
const ME = TEST_ACCOUNT.id;
const overview = (
  change: Partial<typeof SAFETY_DEFAULTS> = {},
  limitUntil: string | null = null,
) => ({
  settings: { ...SAFETY_DEFAULTS, ...change },
  restricted: 1,
  limitUntil,
});
const openPost = async (value: Post, extra: Record<string, unknown[]> = {}) => {
  const calls = mockServer({ [POST_PATH]: [value, value], ...extra });
  await renderRouter(routes(), { initialUrl: `/social/publicacion/${POST_ID}` });
  await screen.findAllByText('jordimas');
  return calls;
};

beforeEach(signedIn);

describe('Explorar (SOC-12)', () => {
  test('filtra por interés y busca personas, etiquetas y lugares', async () => {
    const calls = mockServer({
      '/v1/social/explore': [page([post()]), page([])],
      '/v1/social/explore/search': [
        {
          accounts: [LAIA],
          tags: [{ tag: 'gracia', posts: 3 }],
          places: [{ name: 'Gràcia, Barcelona', posts: 2 }],
        },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/social/explorar' });
    expect(await screen.findByRole('button', { name: /Atardecer/ })).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Comida' }));
    await waitFor(() =>
      expect(calls.filter((c) => c.path === '/v1/social/explore').at(-1)?.query).toBe(
        '?interest=comida',
      ),
    );
    await fireEvent.changeText(screen.getByLabelText('Buscar personas, etiquetas y lugares'), 'gr');
    expect(await screen.findByText('Gràcia, Barcelona')).toBeTruthy();
    expect(screen.getByText('#gracia')).toBeTruthy();
    expect(screen.getByText('@laiagiro')).toBeTruthy();
  });
});

describe('Reposts y denuncias (SOC-14, SOC-24)', () => {
  test('se repostea con una nota desde Compartir', async () => {
    const calls = await openPost(post(), {
      [`/v1/social/profiles/${ME}/following`]: [{ people: [], next: null }],
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Compartir' }));
    await fireEvent.press(await screen.findByText('Repostear con una nota'));
    await fireEvent.changeText(screen.getByLabelText('Nota (opcional)'), 'Qué foto');
    await fireEvent.press(screen.getByRole('button', { name: 'Repostear' }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === `${POST_PATH}/repost`)?.body).toEqual({
        note: 'Qué foto',
      }),
    );
  });

  test('se denuncia una publicación desde «Más»', async () => {
    const calls = await openPost(post());
    await fireEvent.press(screen.getByRole('button', { name: 'Más' }));
    await fireEvent.press(await screen.findByText('Denunciar publicación'));
    await fireEvent.press(screen.getByText('Spam'));
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar denuncia' }));
    expect(await screen.findByText('Denuncia enviada. Gracias por avisar.')).toBeTruthy();
    expect(calls.find((c) => c.path === '/v1/social/reports')?.body).toEqual({
      kind: 'publicacion',
      targetId: POST_ID,
      reason: 'spam',
    });
  });

  test('con coautores se ven en la publicación', async () => {
    await openPost(post({ collaborators: [LAIA] }));
    expect(screen.getByText(/Con @laiagiro/)).toBeTruthy();
  });
});

describe('Archivo (SOC-33)', () => {
  test('se archiva lo propio y aparece en el archivo', async () => {
    const own = post({ own: true, author: { ...JORDI, accountId: ME } });
    const calls = await openPost(own, {
      [`${POST_PATH}/archive`]: [{ ...own, archived: true }],
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Más' }));
    await fireEvent.press(await screen.findByText('Archivar'));
    await waitFor(() =>
      expect(calls.find((c) => c.path === `${POST_PATH}/archive`)?.body).toEqual({
        archived: true,
      }),
    );

    mockServer({
      '/v1/social/stories/mine': [{ stories: [] }],
      '/v1/social/archive/posts': [page([{ ...own, archived: true }])],
    });
    await renderRouter(routes(), { initialUrl: '/social/archivo' });
    expect(await screen.findByText('No hay nada archivado')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Publicaciones' }));
    expect(await screen.findByRole('button', { name: /Atardecer/ })).toBeTruthy();
  });
});

describe('Controles de seguridad (SOC-24, SOC-36)', () => {
  test('cambia quién comenta y limita interacciones', async () => {
    const calls = mockServer({
      '/v1/social/safety': [
        overview(),
        overview(),
        overview({ comments: 'seguidores' }),
        overview({ comments: 'seguidores' }),
      ],
      '/v1/social/safety/limit': [overview({ comments: 'seguidores' }, new Date().toISOString())],
    });
    await renderRouter(routes(), { initialUrl: '/social/seguridad' });
    await fireEvent.press(await screen.findByText('Comentar'));
    await fireEvent.press(await screen.findByText('Seguidores'));
    await waitFor(() =>
      // Solo lo que cambia: así no se pisa otro ajuste cambiado a la vez.
      expect(calls.find((c) => c.path === '/v1/social/safety' && c.body)?.body).toEqual({
        comments: 'seguidores',
      }),
    );
    await fireEvent.press(screen.getByRole('switch', { name: /Limitar interacciones/ }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === '/v1/social/safety/limit')?.body).toEqual({ days: 7 }),
    );
  });

  test('dos ajustes seguidos se guardan los dos', async () => {
    mockServer({ '/v1/social/safety': [overview()] });
    let answer = (_: SafetyOverview) => {};
    const update = jest
      .spyOn(controlsApi, 'update')
      .mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
      .mockResolvedValueOnce(overview({ comments: 'nadie', hideLikeCounts: true }));
    await renderRouter(routes(), { initialUrl: '/social/seguridad' });
    await fireEvent.press(await screen.findByText('Comentar'));
    await fireEvent.press(await screen.findByText('Nadie'));
    await fireEvent.press(await screen.findByRole('switch', { name: /Ocultar/ }));
    answer(overview({ comments: 'nadie' }));
    await waitFor(() =>
      expect(update.mock.calls).toEqual([[{ comments: 'nadie' }], [{ hideLikeCounts: true }]]),
    );
    expect(await screen.findByText('Nadie')).toBeTruthy();
    update.mockRestore();
  });

  test('palabras ocultas y restringidos', async () => {
    const calls = mockServer({
      '/v1/social/safety': [overview(), overview(), overview({ hiddenWords: ['tonta'] })],
    });
    await renderRouter(routes(), { initialUrl: '/social/seguridad' });
    await fireEvent.press(await screen.findByText('Palabras ocultas'));
    await fireEvent.changeText(screen.getByLabelText('Palabras y emojis'), 'tonta, feo');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() =>
      expect(calls.find((c) => c.body)?.body).toMatchObject({ hiddenWords: ['tonta', 'feo'] }),
    );

    const more = mockServer({
      '/v1/social/restricted': [{ accounts: [LAIA] }, { accounts: [LAIA] }, { accounts: [] }],
    });
    await renderRouter(routes(), { initialUrl: '/social/restringidos' });
    await fireEvent.press(await screen.findByRole('button', { name: 'Quitar, Laia Giró' }));
    await waitFor(() =>
      expect(more.some((c) => c.path === `/v1/social/restricted/${LAIA.accountId}`)).toBe(true),
    );
  });
});

describe('Colaboraciones (SOC-16)', () => {
  test('se acepta una invitación desde Actividad', async () => {
    const at = new Date().toISOString();
    const calls = mockServer({
      '/v1/social/activity': [
        {
          requests: [],
          items: [{ kind: 'collab', postId: POST_ID, cover: null, actor: JORDI, at }],
        },
      ],
    });
    await renderRouter(routes(), { initialUrl: '/social/actividad' });
    expect(
      await screen.findByText('Jordi Mas te invita a ser coautora de su publicación'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: /^Aceptar, / }));
    await waitFor(() =>
      expect(calls.find((c) => c.path === `${POST_PATH}/collaboration`)?.body).toEqual({
        accept: true,
      }),
    );
  });
});
