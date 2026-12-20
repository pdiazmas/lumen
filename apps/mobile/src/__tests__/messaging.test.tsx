import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { backupNow } from '@/messaging/backup';
import type { MessagingRuntime } from '@/messaging/runtime';
import type { StoredMessage } from '@/messaging/store';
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
const JORDI = '01900000-0000-7000-8000-000000000003';
const PROFILES = [
  {
    accountId: TEST_ACCOUNT.id,
    username: 'martasoler',
    displayName: 'Marta Soler',
    verified: false,
  },
  { accountId: LAIA, username: 'laiagiro', displayName: 'Laia Giró', verified: true },
  { accountId: JORDI, username: 'jordipuig', displayName: 'Jordi Puig', verified: false },
];

let server: FakeMessagingServer;
let marta: MessagingRuntime;
let laia: MessagingRuntime;
/** Reloj de Laia: las pruebas de edición lo adelantan. */
let laiaClock = 0;

beforeEach(async () => {
  signedIn();
  laiaClock = 0;
  server = new FakeMessagingServer();
  marta = await server.runtime(TEST_ACCOUNT.id, PROFILES);
  laia = await server.runtime(LAIA, PROFILES, () => new Date(Date.now() + laiaClock));
  useMessaging.setState({ status: 'ready', runtime: marta });
});

describe('Chat cifrado (MSG-01)', () => {
  test('cada modo tiene su bandeja y el chat se lee y se contesta', async () => {
    await laia.sendText(TEST_ACCOUNT.id, 'dating', '¿Cenamos el viernes?');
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
    expect(reply.map((m) => m.body.kind === 'text' && m.body.text)).toEqual([
      '¿Cenamos el viernes?',
      'Sí. ¿Reservo en Can Segre?',
    ]);
  });

  test('el número de seguridad es el mismo en los dos móviles (SEC-17)', async () => {
    await laia.sendText(TEST_ACCOUNT.id, 'social', 'Hola');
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

    await laia.sendText(TEST_ACCOUNT.id, 'social', 'Mensaje secreto');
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

const openChat = async (peer = LAIA) => {
  await renderRouter(routes(), { initialUrl: `/mensajes/${peer}` });
};
const last = async (r: MessagingRuntime, peer: string) => (await r.thread('social', peer)).at(-1)!;
const textOf = (m: StoredMessage) => (m.body.kind === 'text' ? m.body.text : null);

describe('Reacciones, respuestas, edición y borrado (MSG-10)', () => {
  test('mantener pulsado un mensaje permite reaccionar y responder', async () => {
    await laia.sendText(TEST_ACCOUNT.id, 'social', 'Perfecto. Me lo recomendó Jordi.');
    await marta.sync();
    await openChat();

    await fireEvent(await screen.findByText('Perfecto. Me lo recomendó Jordi.'), 'longPress');
    await fireEvent.press(await screen.findByRole('button', { name: '👍 Me gusta' }));
    expect(await screen.findByLabelText('Reacciones: Me gusta 1')).toBeTruthy();

    await fireEvent(screen.getByText('Perfecto. Me lo recomendó Jordi.'), 'longPress');
    await fireEvent.press(await screen.findByText('Responder'));
    expect(await screen.findByText('Respondiendo a Laia Giró')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Mensaje'), '¡Genial!');
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar' }));

    await laia.sync();
    const [original, reply] = await laia.thread('social', TEST_ACCOUNT.id);
    expect(original!.reactions).toEqual({ [TEST_ACCOUNT.id]: '👍' });
    expect(reply).toMatchObject({
      replyTo: original!.id,
      body: { kind: 'text', text: '¡Genial!' },
    });
  });

  test('editar solo dentro de 15 minutos y borrar solo lo propio', async () => {
    await laia.sendText(TEST_ACCOUNT.id, 'social', 'Llego a las 9');
    await marta.sync();
    const target = await last(laia, TEST_ACCOUNT.id);

    await laia.edit(target, 'Llego a las 9 y media');
    await marta.sync();
    const edited = await last(marta, LAIA);
    expect(textOf(edited)).toBe('Llego a las 9 y media');
    expect(edited.editedAt).toBeDefined();

    laiaClock = 16 * 60_000;
    expect(laia.canEdit(target)).toBe(false);
    await laia.send(TEST_ACCOUNT.id, 'social', {
      kind: 'edit',
      targetId: target.id,
      text: 'Tarde',
    });
    await marta.send(LAIA, 'social', { kind: 'delete', targetId: target.id });
    await marta.sync();
    expect(textOf(await marta.message(target.id).then((m) => m!))).toBe('Llego a las 9 y media');

    await laia.remove(target);
    await marta.sync();
    expect((await marta.message(target.id))!.body).toEqual({ kind: 'deleted' });
  });
});

describe('Archivos, contactos y notas de voz (MSG-04, MSG-09, MSG-36)', () => {
  test('el archivo viaja cifrado y al reenviarlo no se vuelve a subir', async () => {
    const pdf = new TextEncoder().encode('Carta del restaurante');
    server.localFiles.set('file:///carta.pdf', pdf);
    await marta.sendFile(LAIA, 'social', {
      uri: 'file:///carta.pdf',
      type: 'file',
      mime: 'application/pdf',
      name: 'carta.pdf',
    });
    const [sealed] = [...server.blobs.values()];
    expect(new TextDecoder().decode(sealed)).not.toContain('Carta del restaurante');

    await laia.sync();
    const received = await last(laia, TEST_ACCOUNT.id);
    if (received.body.kind !== 'attachment') throw new Error('se esperaba un adjunto');
    const uri = await laia.openAttachment(received.body.attachment);
    expect(server.localFiles.get(uri)).toEqual(pdf);

    await laia.forward(received, TEST_ACCOUNT.id);
    await marta.sync();
    expect(await last(marta, LAIA)).toMatchObject({ forwarded: true, body: received.body });
    expect(server.blobs.size).toBe(1);
  });

  test('comparte un contacto de LUMEN desde el chat', async () => {
    mockServer({ '/v1/directory': [{ profiles: [PROFILES[2]] }] });
    await openChat();
    await fireEvent.press(await screen.findByRole('button', { name: 'Adjuntar' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Contacto' }));
    expect(await screen.findByText('Enviar un contacto')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Nombre, @usuario o teléfono'), '@jordi');
    await fireEvent.press(await screen.findByText('@jordipuig'));

    expect(await screen.findByText('Contacto de LUMEN')).toBeTruthy();
    await laia.sync();
    expect((await last(laia, TEST_ACCOUNT.id)).body).toEqual({
      kind: 'contact',
      contact: { accountId: JORDI, username: 'jordipuig', displayName: 'Jordi Puig' },
    });
  });

  test('graba y envía una nota de voz', async () => {
    server.localFiles.set('file:///cache/voz.m4a', new Uint8Array([1, 2, 3]));
    await openChat();
    await fireEvent.press(await screen.findByRole('button', { name: 'Grabar nota de voz' }));
    expect(await screen.findByText('Grabando')).toBeTruthy();
    await act(() => fireEvent.press(screen.getByRole('button', { name: 'Enviar nota de voz' })));

    expect(await screen.findByRole('button', { name: 'Reproducir' })).toBeTruthy();
    await laia.sync();
    const { body } = await last(laia, TEST_ACCOUNT.id);
    expect(body).toMatchObject({
      kind: 'attachment',
      attachment: { type: 'voice', durationMs: 4000 },
    });
  });
});
