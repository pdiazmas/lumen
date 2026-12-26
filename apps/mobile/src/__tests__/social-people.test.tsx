/** Lo añadido en la ronda 8 de la auditoría de Social: responder, me gusta, silenciar, describir. */
import type { Activity, Comment } from '@lumen/contracts';
import { markQuieted } from '@/pillars/social/quietedAuthors';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { mockServer, routes, serverFailure, signedIn, TEST_ACCOUNT } from '@/testing/router';
import { JORDI, LAIA, photo, post } from '@/testing/socialFixtures';

// Propia de este archivo: lo quitado de las listas se recuerda en toda la app.
const ID = '01900000-0000-7000-8000-0000000000e8';
const PATH = `/v1/social/posts/${ID}`;
const SHOWN = post({ id: ID });
const openPost = async (shown = SHOWN, extra: Record<string, unknown[]> = {}) => {
  const calls = mockServer({ [PATH]: [shown, shown], ...extra });
  await renderRouter(routes(), { initialUrl: `/social/publicacion/${ID}` });
  await screen.findAllByText('jordimas');
  return calls;
};
const card = (person: typeof LAIA) => ({ ...person, following: 'none' as const, private: false });
const comment = (n: number, author: Comment['author']): Comment => ({
  id: `01900000-0000-7000-8000-0000000000f${n}`,
  author,
  body: `Comentario ${n}`,
  createdAt: new Date().toISOString(),
  likes: 0,
  liked: false,
  canDelete: false,
  hidden: false,
});

beforeEach(signedIn);

test('«Responder» pone delante a quién, sin repetirlo ni perder lo escrito', async () => {
  await openPost(SHOWN, {
    [`${PATH}/comments`]: [{ comments: [comment(1, LAIA), comment(2, JORDI)], next: null }],
  });
  const field = () => screen.getByLabelText('Añade un comentario');
  await fireEvent.press(await screen.findByRole('button', { name: 'Responder a Laia Giró' }));
  expect(field().props.value).toBe('@laiagiro ');
  await fireEvent.changeText(field(), '@laiagiro qué bien');
  await fireEvent.press(screen.getByRole('button', { name: 'Responder a Jordi Mas' }));
  expect(field().props.value).toBe('@jordimas qué bien');
});

test('tocar los me gusta enseña quién los ha dado (SOC-17)', async () => {
  await openPost(SHOWN, {
    [`${PATH}/likes`]: [{ people: [card(LAIA)], next: null }],
  });
  await fireEvent.press(screen.getByRole('button', { name: '128 me gusta' }));
  expect(await screen.findByText('A quién le gusta')).toBeTruthy();
  expect(await screen.findByText('Laia Giró')).toBeTruthy();
});

test('«No me interesa» se manda desde «Más»', async () => {
  const calls = await openPost();
  await fireEvent.press(screen.getByRole('button', { name: 'Más' }));
  await fireEvent.press(await screen.findByText('No me interesa'));
  await waitFor(() => expect(calls.some((c) => c.path === `${PATH}/not-interested`)).toBe(true));
});

test('la descripción de la foto la lee el lector de pantalla y se cambia al editar (NFR-13)', async () => {
  const id = '01900000-0000-7000-8000-0000000000c8';
  const mine = post({
    id: ID,
    own: true,
    author: { ...JORDI, accountId: TEST_ACCOUNT.id },
    media: [{ ...photo(id), alt: 'La Seu Vella' }],
  });
  await openPost(mine);
  expect(screen.getAllByLabelText(/La Seu Vella/).length).toBeGreaterThan(0);

  const calls = mockServer({ [PATH]: [mine, mine] });
  await renderRouter(routes(), { initialUrl: `/social/editar-publicacion/${ID}` });
  await fireEvent.press(await screen.findByText('Descripción de las fotos'));
  const field = await screen.findByLabelText('Qué se ve en la 1');
  expect(field.props.value).toBe('La Seu Vella');
  await fireEvent.changeText(field, 'La catedral vieja');
  await fireEvent.press(screen.getByRole('button', { name: 'Hecho' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
  await waitFor(() =>
    expect(calls.find((c) => c.body)?.body).toMatchObject({ alts: { [id]: 'La catedral vieja' } }),
  );
});

test('al silenciar a alguien desde su perfil, lo suyo sale de Social sin recargar', async () => {
  const list = { posts: [SHOWN], next: null };
  mockServer({ '/v1/social/feed': [list, list], '/v1/social/stories': [{ rings: [] }] });
  await renderRouter(routes(), { initialUrl: '/social' });
  expect(await screen.findByRole('button', { name: '128 me gusta' })).toBeTruthy();
  markQuieted(JORDI.accountId);
  await waitFor(() => expect(screen.queryByRole('button', { name: '128 me gusta' })).toBeNull());
});

test('si guardar falla tras crear la colección, repetir no crea otra igual', async () => {
  const collection = {
    id: '01900000-0000-7000-8000-0000000000ec',
    name: 'Rutas',
    count: 0,
    cover: null,
  };
  const calls = await openPost(SHOWN, {
    '/v1/social/saved': [{ all: { count: 0, cover: null }, collections: [] }],
    '/v1/social/collections': [collection, collection],
    [`${PATH}/save`]: [serverFailure(500, 'INTERNAL'), null],
  });
  await fireEvent.press(screen.getByRole('button', { name: 'Guardar', selected: false }));
  await fireEvent.changeText(await screen.findByLabelText('Nombre de la colección'), 'Rutas');
  const create = () => fireEvent.press(screen.getByRole('button', { name: 'Nueva colección' }));
  const saves = () => calls.filter((c) => c.path === `${PATH}/save`).length;
  await create();
  await waitFor(() => expect(saves()).toBe(1));
  await create();
  await waitFor(() => expect(saves()).toBe(2));
  expect(calls.filter((c) => c.path === '/v1/social/collections')).toHaveLength(1);
});

test('silenciados: se ven y se quitan', async () => {
  const calls = mockServer({
    '/v1/social/muted': [{ accounts: [LAIA] }, { accounts: [] }],
  });
  await renderRouter(routes(), { initialUrl: '/social/silenciados' });
  await fireEvent.press(await screen.findByRole('button', { name: 'Quitar, Laia Giró' }));
  expect(await screen.findByText('No has silenciado a nadie')).toBeTruthy();
  expect(calls.some((c) => c.path === `/v1/social/muted/${LAIA.accountId}`)).toBe(true);
});

test('la actividad dice quién ha aceptado tu solicitud, en su sitio por fecha', async () => {
  const activity: Activity = {
    requests: [],
    items: [
      { kind: 'follow', actor: card(JORDI), at: new Date(Date.now() - 60_000).toISOString() },
    ],
    accepted: [{ actor: card(LAIA), at: new Date().toISOString() }],
  };
  mockServer({ '/v1/social/activity': [activity] });
  await renderRouter(routes(), { initialUrl: '/social/actividad' });
  const rows = await screen.findAllByText(/ha aceptado tu solicitud|ha empezado a seguirte/);
  expect(rows.map((r) => r.props.children)).toEqual([
    'Laia Giró ha aceptado tu solicitud',
    'Jordi Mas ha empezado a seguirte',
  ]);
});
