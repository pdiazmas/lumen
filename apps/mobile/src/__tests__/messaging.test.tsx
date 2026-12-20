import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { backupNow } from '@/messaging/backup';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging } from '@/messaging/state';
import { FakeMessagingServer } from '@/testing/messaging';
import { mockServer, routes, signedIn, TEST_ACCOUNT } from '@/testing/router';

jest.mock('expo-localization', () => ({ getLocales: () => [{ languageTag: 'es-ES' }] }));
jest.mock('expo-secure-store', () => require('@/testing/secureStore'));
jest.mock('react-native', () => {
  const rn = jest.requireActual('react-native');
  rn.Platform.OS = 'ios';
  return rn;
});

const LAIA = '01900000-0000-7000-8000-000000000002';
const PROFILES = [
  {
    accountId: TEST_ACCOUNT.id,
    username: 'martasoler',
    displayName: 'Marta Soler',
    verified: false,
  },
  { accountId: LAIA, username: 'laiagiro', displayName: 'Laia Giró', verified: true },
];

let marta: MessagingRuntime;
let laia: MessagingRuntime;

beforeEach(async () => {
  signedIn();
  const server = new FakeMessagingServer();
  marta = await server.runtime(TEST_ACCOUNT.id, PROFILES);
  laia = await server.runtime(LAIA, PROFILES);
  useMessaging.setState({ status: 'ready', runtime: marta });
});

describe('Chat cifrado (MSG-01)', () => {
  test('cada modo tiene su bandeja y el chat se lee y se contesta', async () => {
    await laia.send(TEST_ACCOUNT.id, 'dating', '¿Cenamos el viernes?');
    await marta.sync();
    await renderRouter(routes(), { initialUrl: '/mensajes' });

    expect(await screen.findByText('Cada modo tiene su bandeja. No se mezclan.')).toBeTruthy();
    expect(screen.getByText('Sin conversaciones')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Citas' }));
    await fireEvent.press(await screen.findByText('Laia Giró'));

    expect(await screen.findByText('¿Cenamos el viernes?')).toBeTruthy();
    expect(screen.getByLabelText('Cifrado de extremo a extremo')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Mensaje'), 'Sí. ¿Reservo en Can Segre?');
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar' }));
    expect(await screen.findByText('Sí. ¿Reservo en Can Segre?')).toBeTruthy();

    await laia.sync();
    const reply = await laia.thread('dating', TEST_ACCOUNT.id);
    expect(reply.map((m) => m.text)).toEqual([
      '¿Cenamos el viernes?',
      'Sí. ¿Reservo en Can Segre?',
    ]);
  });

  test('el número de seguridad es el mismo en los dos móviles (SEC-17)', async () => {
    await laia.send(TEST_ACCOUNT.id, 'social', 'Hola');
    await marta.sync();
    const theirs = await laia.safetyNumber(TEST_ACCOUNT.id);
    await renderRouter(routes(), { initialUrl: `/mensajes/verificar/${LAIA}` });
    const first = theirs!.displayable.slice(0, 5);
    expect(await screen.findByText(new RegExp(`^${first} `))).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Escanear el código de Laia Giró' })).toBeTruthy();
    expect(await marta.matchesScanned(LAIA, theirs!.scannable)).toBe(true);
  });

  test('busca por @usuario y abre el chat', async () => {
    mockServer({ '/v1/directory': [{ profiles: [PROFILES[1]] }] });
    await renderRouter(routes(), { initialUrl: '/mensajes/nuevo' });
    await fireEvent.changeText(screen.getByLabelText('Nombre, @usuario o teléfono'), '@laia');
    await fireEvent.press(await screen.findByText('@laiagiro'));
    await waitFor(() => expect(screen).toHavePathname(`/mensajes/${LAIA}`));
  });

  test('sin libsignal nativo (navegador) no hay chat y se explica', async () => {
    useMessaging.setState({ status: 'unavailable', runtime: null });
    await renderRouter(routes(), { initialUrl: '/mensajes' });
    expect(await screen.findByText('El chat cifrado está en la app')).toBeTruthy();
  });
});

describe('Copia cifrada (MSG-28)', () => {
  test('el servidor solo recibe bytes cifrados y el código de recuperación la abre', async () => {
    let stored: Uint8Array | null = null;
    global.fetch = jest.fn(async (url: string, init?: { method?: string; body?: Uint8Array }) => {
      const path = new URL(url).pathname;
      if (path === '/v1/messaging/backup' && init?.method === 'PUT') stored = init.body!;
      const body = path === '/v1/messaging/backup/info' ? { backup: null } : null;
      return {
        ok: true,
        status: body ? 200 : 204,
        json: async () => body,
        arrayBuffer: async () => stored!.buffer,
      };
    }) as unknown as typeof fetch;

    await laia.send(TEST_ACCOUNT.id, 'social', 'Mensaje secreto');
    await marta.sync();
    await backupNow(marta);
    expect(new TextDecoder().decode(stored!)).not.toContain('Mensaje secreto');

    await renderRouter(routes(), { initialUrl: '/mensajes/copia' });
    await fireEvent.press(await screen.findByText('Clave de la copia'));
    const code = screen.getByText(/^[0-9a-f]{4}( [0-9a-f]{4}){15}$/).props.children as string;
    await fireEvent.changeText(screen.getByLabelText('Código de recuperación'), code);
    await fireEvent.press(screen.getByRole('button', { name: 'Recuperar una copia' }));
    expect(await screen.findByText('Recuperados 1 mensajes')).toBeTruthy();
  });
});
