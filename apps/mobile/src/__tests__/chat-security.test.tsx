import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging } from '@/messaging/state';
import { FakeMessagingServer } from '@/testing/messaging';
import { fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { mockServer, routes, signedIn, TEST_ACCOUNT } from '@/testing/router';

const ME = TEST_ACCOUNT.id;
const LAIA = '01900000-0000-7000-8000-000000000002';
const PROFILES = [
  { accountId: ME, username: 'yo', displayName: 'Marta', verified: false },
  { accountId: LAIA, username: 'laia', displayName: 'Laia', verified: false },
];
let server: FakeMessagingServer;
let mine: MessagingRuntime;

/** Laia ha estrenado móvil: su identidad ha cambiado y falta aceptarla. */
beforeEach(async () => {
  signedIn();
  mockServer({});
  server = new FakeMessagingServer();
  mine = await server.runtime(ME, PROFILES);
  const laia = await server.runtime(LAIA, PROFILES);
  await laia.accept(ME, 'social');
  await mine.sendText(LAIA, 'social', 'Hola');
  await laia.sync();
  await laia.sendText(ME, 'social', 'Buenas');
  await mine.sync();
  await server.runtime(LAIA, PROFILES);
  await mine.sendText(LAIA, 'social', '¿Sigues ahí?').catch(() => undefined);
  useMessaging.setState({ status: 'ready', runtime: mine });
});

test('aceptar una identidad sin conexión lo dice, y con conexión se acepta (R7B-01)', async () => {
  await renderRouter(routes(), { initialUrl: `/mensajes/${LAIA}` });
  server.offline = true;
  await fireEvent.press(await screen.findByRole('button', { name: /^Aceptar/ }));
  expect(await screen.findByText(/conexión/)).toBeTruthy();
  expect(mine.identityChanges.has(LAIA)).toBe(true);
  server.offline = false;
  await fireEvent.press(screen.getByRole('button', { name: /^Aceptar/ }));
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Aceptar/ })).toBeNull());
  expect(mine.identityChanges.has(LAIA)).toBe(false);
});

test('si la identidad vuelve a cambiar, se pide verificarla otra vez (R7B-01)', async () => {
  await mine.safetyNumber(LAIA);
  await server.runtime(LAIA, PROFILES);
  await renderRouter(routes(), { initialUrl: `/mensajes/${LAIA}` });
  await fireEvent.press(await screen.findByRole('button', { name: /^Aceptar/ }));
  expect(await screen.findByText(/Ha vuelto a cambiar/)).toBeTruthy();
});

test('verificar el cifrado sin conexión no dice que falta el código: deja reintentar (R7B-02)', async () => {
  server.offline = true;
  await renderRouter(routes(), { initialUrl: `/mensajes/verificar/${LAIA}` });
  const retry = await screen.findByRole('button', { name: 'Reintentar' });
  expect(screen.queryByText(/Aún no hay código/)).toBeNull();
  server.offline = false;
  await fireEvent.press(retry);
  expect(await screen.findByRole('button', { name: 'Escanear su código' })).toBeTruthy();
});

test('reenviar un mensaje que ya no está deja volver atrás (R7B-03)', async () => {
  await renderRouter(routes(), {
    initialUrl: '/mensajes/nuevo?reenviar=01900000-0000-7000-8000-00000000dead',
  });
  expect(await screen.findByText('Reenviar a')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Atrás' })).toBeTruthy();
});
