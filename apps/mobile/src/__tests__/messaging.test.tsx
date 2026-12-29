import type { GroupChange } from '@lumen/contracts';
import { compileWith } from '@/testing/pillars';
import { act, fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { backupIfDue, backupNow } from '@/messaging/backup';
import { CallManager, RING_WINDOW_MS } from '@/calls/manager';
import { isOffensive } from '@/messaging/offensive';
import { usePreventScreenCapture } from 'expo-screen-capture';
import { allowedCreation, DEFAULT_GROUP_SETTINGS, permits, withChange } from '@/messaging/groups';
import type { MessagingRuntime } from '@/messaging/runtime';
import { createNodeOlmEngine } from '@lumen/crypto/olm';
import { forwardLimit } from '@/messaging/store';
import type { GroupRecord, StoredMessage } from '@/messaging/store';
import { useMessaging } from '@/messaging/state';
import { FakeCallServer } from '@/testing/calls';
import { FakeMessagingServer } from '@/testing/messaging';
import { mockServer, routes, signedIn, TEST_ACCOUNT } from '@/testing/router';
import { MemoryMessagingStore } from '@/messaging/memoryStore';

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
  laia = await server.runtime(LAIA, PROFILES, { now: () => new Date(Date.now() + laiaClock) });
  // Marta y Laia ya se conocen: sus mensajes no llegan como solicitudes (MSG-33).
  await marta.accept(LAIA, 'social');
  await laia.accept(TEST_ACCOUNT.id, 'social');
  useMessaging.setState({ status: 'ready', runtime: marta });
});

describe('Chat cifrado (MSG-01)', () => {
  test('repetir un envío cuya respuesta se perdió no duplica el mensaje (EST-80)', async () => {
    server.loseNextSendReply = true;
    await marta.sendText(LAIA, 'social', 'Llego en diez minutos');
    expect(await marta.pendingIn(LAIA, 'social')).toHaveLength(1);
    await marta.flushPending();
    expect(await marta.pendingIn(LAIA, 'social')).toEqual([]);
    await laia.sync();
    const texts = (await laia.thread('social', TEST_ACCOUNT.id)).filter(
      (m) => m.body.kind === 'text',
    );
    expect(texts).toHaveLength(1);
  });

  test('el envío fallido se repite con el mismo id también tras cerrar la app (EST-80)', async () => {
    const device = { engine: createNodeOlmEngine(), store: new MemoryMessagingStore() };
    const before = await server.runtime(JORDI, PROFILES, device);
    server.loseNextSendReply = true;
    await before.sendText(LAIA, 'social', 'Ya salgo');
    const after = await server.runtime(JORDI, PROFILES, device);
    await after.flushPending();
    await laia.sync();
    expect(await laia.thread('social', JORDI)).toHaveLength(1);
    expect(await device.store.listOutgoing()).toEqual([]);
  });

  test('un aviso que llega durante una descarga provoca otra al terminar (SYNC-01)', async () => {
    await marta.sendText(LAIA, 'social', 'uno');
    const running = laia.sync();
    await marta.sendText(LAIA, 'social', 'dos');
    // El aviso del segundo mensaje llega con la primera descarga aún en marcha.
    const noticed = laia.sync();
    await Promise.all([running, noticed]);
    const texts = (await laia.thread('social', TEST_ACCOUNT.id)).filter(
      (m) => m.body.kind === 'text',
    );
    expect(texts).toHaveLength(2);
  });

  test('sin conexión el chat arranca y enseña el historial guardado (ROB-23)', async () => {
    const device = { engine: createNodeOlmEngine(), store: new MemoryMessagingStore() };
    const before = await server.runtime(JORDI, PROFILES, device);
    await before.sendText(LAIA, 'social', 'Guardado en el móvil');
    server.offline = true;
    const after = await server.runtime(JORDI, PROFILES, { ...device, sync: false });
    expect(await after.thread('social', LAIA)).toHaveLength(1);
    // Al volver la red sigue siendo el mismo dispositivo: Laia no ve un cambio de identidad.
    server.offline = false;
    await after.sendText(LAIA, 'social', 'Ya hay red');
    await laia.sync();
    expect(await laia.thread('social', JORDI)).toHaveLength(2);
    expect(laia.identityChanges.size).toBe(0);
  });

  test('lo escrito sin conexión queda pendiente y sale solo, en orden, al volver', async () => {
    const device = { engine: createNodeOlmEngine(), store: new MemoryMessagingStore() };
    const jordi = await server.runtime(JORDI, PROFILES, device);
    await jordi.sendText(LAIA, 'social', 'Hola');
    server.offline = true;
    await jordi.sendText(LAIA, 'social', 'uno');
    await jordi.sendText(LAIA, 'social', 'dos');
    expect((await jordi.pendingIn(LAIA, 'social')).map((p) => p.message.body.kind)).toEqual([
      'text',
      'text',
    ]);
    expect(await jordi.thread('social', LAIA)).toHaveLength(1);
    // Cerrar y abrir la app no los pierde.
    const reopened = await server.runtime(JORDI, PROFILES, { ...device, sync: false });
    expect(await reopened.pendingIn(LAIA, 'social')).toHaveLength(2);

    server.offline = false;
    await reopened.sync();
    await reopened.flushPending();
    expect(await reopened.pendingIn(LAIA, 'social')).toEqual([]);
    expect(await device.store.listOutgoing()).toEqual([]);
    await laia.sync();
    const texts = (await laia.thread('social', JORDI)).map((m) =>
      m.body.kind === 'text' ? m.body.text : '',
    );
    expect(texts).toEqual(['Hola', 'uno', 'dos']);
  });

  test('un pendiente que el servidor rechaza no se reintenta solo: se reintenta a mano o se descarta', async () => {
    server.offline = true;
    await marta.sendText(LAIA, 'social', 'luego');
    server.offline = false;
    server.refuses.add(LAIA);
    await marta.flushPending();
    const [failed] = await marta.pendingIn(LAIA, 'social');
    expect(failed?.failed).toBe(true);
    await marta.flushPending();
    expect(await marta.pendingIn(LAIA, 'social')).toHaveLength(1);
    server.refuses.clear();
    await marta.retryPending(failed!.message.id);
    expect(await marta.pendingIn(LAIA, 'social')).toEqual([]);
    await laia.sync();
    expect(await laia.thread('social', TEST_ACCOUNT.id)).toHaveLength(1);

    server.offline = true;
    await marta.sendText(LAIA, 'social', 'mejor no');
    const [unwanted] = await marta.pendingIn(LAIA, 'social');
    await marta.discardPending(unwanted!.message.id);
    expect(await marta.pendingIn(LAIA, 'social')).toEqual([]);
    server.offline = false;
  });

  test('cada modo tiene su bandeja y el chat se lee y se contesta', async () => {
    compileWith();
    await marta.accept(LAIA, 'dating');
    await laia.sendText(TEST_ACCOUNT.id, 'dating', '¿Cenamos el viernes?');
    await marta.sync();
    await renderRouter(routes(), { initialUrl: '/mensajes' });

    expect(await screen.findByText('Cada modo tiene su bandeja. No se mezclan.')).toBeTruthy();
    expect(screen.getByText('Sin conversaciones')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Citas' }));
    await fireEvent.press(await screen.findByText('Laia Giró'));

    expect(await screen.findByText('¿Cenamos el viernes?')).toBeTruthy();
    expect(screen.getByLabelText('Chat de Citas · Cifrado')).toBeTruthy();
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

  test('si la otra persona no ha abierto LUMEN en ningún móvil, se dice y el mensaje se queda en el chat (AUD-09)', async () => {
    await marta.accept(JORDI, 'social');
    await renderRouter(routes(), { initialUrl: `/mensajes/${JORDI}?modo=social` });
    await fireEvent.changeText(await screen.findByLabelText('Mensaje'), 'Hola, Jordi');
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar' }));
    expect(
      await screen.findByText(
        'Jordi Puig todavía no ha abierto LUMEN en ningún móvil y no puede recibir mensajes cifrados.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('No se ha enviado. Inténtalo de nuevo.')).toBeNull();
    expect(screen.getByLabelText('Mensaje').props.value).toBe('');
    expect(await screen.findByText('Hola, Jordi')).toBeTruthy();
    expect(screen.getByText('No enviado · toca para decidir')).toBeTruthy();
  });

  test('el número de seguridad es el mismo en los dos móviles (SEC-17)', async () => {
    await laia.sendText(TEST_ACCOUNT.id, 'social', 'Hola');
    await marta.sync();
    const theirs = await laia.safetyNumber(TEST_ACCOUNT.id);
    await renderRouter(routes(), { initialUrl: `/mensajes/verificar/${LAIA}` });
    const first = theirs!.displayable.slice(0, 5);
    expect(await screen.findByText(new RegExp(`^${first} `))).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Escanear su código' })).toBeTruthy();
    expect(await marta.matchesScanned(LAIA, theirs!.scannable)).toBe(true);
  });

  test('busca por @usuario y abre el chat', async () => {
    mockServer({ '/v1/directory': [{ profiles: [PROFILES[1]] }] });
    await renderRouter(routes(), { initialUrl: '/mensajes/nuevo' });
    await fireEvent.changeText(screen.getByLabelText('Buscar por nombre o @usuario'), '@laia');
    await fireEvent.press(await screen.findByText('@laiagiro'));
    await waitFor(() => expect(screen).toHavePathname(`/mensajes/${LAIA}`));
  });

  test('sin núcleo criptográfico no hay chat y se explica', async () => {
    useMessaging.setState({ status: 'unavailable', runtime: null });
    await renderRouter(routes(), { initialUrl: '/mensajes' });
    expect(await screen.findByText('No se puede chatear en este navegador')).toBeTruthy();
  });

  test('con los chats abiertos en otra pestaña se pueden traer a esta (D-288)', async () => {
    const takeOver = jest.fn();
    await renderRouter(routes(), { initialUrl: '/mensajes' });
    await act(async () => useMessaging.setState({ status: 'elsewhere', runtime: null, takeOver }));
    await fireEvent.press(await screen.findByText('Usar aquí'));
    expect(takeOver).toHaveBeenCalled();
  });

  test('sin llamadas (navegador) no se ofrece llamar, y su pantalla lo explica (D-288)', async () => {
    useMessaging.setState({ calls: null });
    await renderRouter(routes(), { initialUrl: '/mensajes/llamadas' });
    expect(await screen.findByText('Las llamadas están en la app del móvil')).toBeTruthy();
    await act(() => screen.unmount());
    await renderRouter(routes(), { initialUrl: '/mensajes' });
    expect(screen.queryByLabelText('Llamadas')).toBeNull();
  });
});

describe('Copia cifrada (MSG-28)', () => {
  test('el servidor solo recibe bytes cifrados y el código de recuperación la abre', async () => {
    let stored: Uint8Array | null = null;
    global.fetch = jest.fn(async (url: string, init?: { method?: string; body?: Uint8Array }) => {
      const path = new URL(url).pathname;
      if (path === '/v1/messaging/backup' && init?.method === 'PUT') stored = init.body!;
      const backup = stored && { updatedAt: new Date().toISOString(), size: stored.length };
      const body = path === '/v1/messaging/backup/info' ? { backup } : null;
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
    await fireEvent.press(await screen.findByRole('button', { name: /^Código de la copia/ }));
    const code = screen.getByText(/^[0-9a-f]{4}( [0-9a-f]{4}){15}$/).props.children as string;
    await fireEvent.changeText(screen.getByLabelText('Código de la copia'), code);
    await fireEvent.press(screen.getByRole('button', { name: 'Recuperar una copia' }));
    expect(await screen.findByText('Recuperado 1 mensaje')).toBeTruthy();
  });

  test('la copia automática no pisa la de otro móvil, y sí renueva la propia (SEG-45)', async () => {
    const uploads: Uint8Array[] = [];
    let offline = false;
    let stored: Uint8Array = new Uint8Array();
    let old = new Date(Date.now() - 3 * 24 * 3600_000).toISOString();
    global.fetch = jest.fn(async (url: string, init?: { method?: string; body?: Uint8Array }) => {
      const path = new URL(url).pathname;
      if (path === '/v1/messaging/backup' && init?.method === 'PUT') {
        stored = init.body!;
        uploads.push(stored);
      }
      const body =
        path === '/v1/messaging/backup/info'
          ? { backup: { updatedAt: old, size: stored.length } }
          : null;
      if (offline && !body && init?.method !== 'PUT') throw new TypeError('Network request failed');
      return {
        ok: true,
        status: body ? 200 : 204,
        json: async () => body,
        arrayBuffer: async () => stored.buffer,
      };
    }) as unknown as typeof fetch;

    // La copia del servidor la hizo el móvil anterior; este se estrena con otra clave.
    await backupNow(marta);
    uploads.length = 0;
    await SecureStore.deleteItemAsync(`lumen.messaging.backup.${TEST_ACCOUNT.id}`);
    await marta.noteBackup(undefined);

    // Si la copia no se puede bajar, no se decide nada: se vuelve a comprobar la próxima vez (ROB-35).
    offline = true;
    await expect(backupIfDue(marta)).rejects.toBeTruthy();
    offline = false;
    await backupIfDue(marta);
    expect(uploads).toHaveLength(0);
    // Tras «Hacer copia ahora» la copia ya es de este móvil y la automática la renueva.
    await backupNow(marta);
    await backupIfDue(marta);
    expect(uploads).toHaveLength(2);

    // Otro móvil de la cuenta, con otra clave, sube la suya: este deja de darla por propia (ROB-36).
    const mine = await SecureStore.getItemAsync(`lumen.messaging.backup.${TEST_ACCOUNT.id}`);
    await SecureStore.deleteItemAsync(`lumen.messaging.backup.${TEST_ACCOUNT.id}`);
    await backupNow(marta);
    await SecureStore.setItemAsync(`lumen.messaging.backup.${TEST_ACCOUNT.id}`, mine!);
    old = new Date(Date.now() - 2 * 24 * 3600_000).toISOString();
    uploads.length = 0;
    await backupIfDue(marta);
    expect(uploads).toHaveLength(0);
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
    server.now = () => new Date(Date.now() + laiaClock);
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
    expect(await last(marta, LAIA)).toMatchObject({ forwarded: 1, body: received.body });
    expect(server.blobs.size).toBe(1);
  });

  test('comparte un contacto de LUMEN desde el chat', async () => {
    mockServer({ '/v1/directory': [{ profiles: [PROFILES[2]] }] });
    await openChat();
    await fireEvent.press(await screen.findByRole('button', { name: 'Adjuntar' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Contacto' }));
    expect(await screen.findByText('Enviar un contacto')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Buscar por nombre o @usuario'), '@jordi');
    await fireEvent.press(await screen.findByText('@jordipuig'));

    expect(await screen.findByText('Contacto de LUMEN')).toBeTruthy();
    await laia.sync();
    expect((await last(laia, TEST_ACCOUNT.id)).body).toEqual({
      kind: 'contact',
      contact: { accountId: JORDI, username: 'jordipuig', displayName: 'Jordi Puig' },
    });
  });

  test('desde el chat se paga a quien hablas, con su hoja de pago en Banco (MSG-29)', async () => {
    compileWith();
    const calls = mockServer({
      [`/v1/banco/payees/${LAIA}`]: [
        {
          person: {
            accountId: LAIA,
            username: 'laiagiro',
            displayName: 'Laia Giró',
            verified: true,
          },
          firstTime: false,
        },
      ],
      '/v1/banco/account': [
        {
          verified: true,
          sandbox: true,
          account: {
            iban: 'ES1299990001001234564417',
            balanceCents: 5000,
            weekDeltaCents: 0,
            openedAt: '2026-12-01T10:00:00.000Z',
          },
        },
      ],
    });
    await openChat();
    await fireEvent.press(await screen.findByRole('button', { name: 'Adjuntar' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Enviar dinero' }));
    await waitFor(() =>
      expect(calls.some((c) => c.path === `/v1/banco/payees/${LAIA}`)).toBe(true),
    );
    expect(await screen.findByLabelText('Importe en euros')).toBeTruthy();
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

describe('Grupos, encuestas y eventos (MSG-02, MSG-03, MSG-13, MSG-14)', () => {
  let jordi: MessagingRuntime;
  beforeEach(async () => {
    jordi = await server.runtime(JORDI, PROFILES);
  });
  const syncAll = () => Promise.all([marta.sync(), laia.sync(), jordi.sync()]);

  test('crea un grupo desde la app y llega a los miembros', async () => {
    mockServer({ '/v1/directory': [{ profiles: [PROFILES[2]] }] });
    await renderRouter(routes(), { initialUrl: '/mensajes/grupo/nuevo' });
    await fireEvent.changeText(await screen.findByLabelText('Nombre del grupo'), 'Piso Lleida');
    await fireEvent.changeText(screen.getByLabelText('Buscar por nombre o @usuario'), '@jordi');
    await fireEvent.press(await screen.findByText('@jordipuig'));
    await fireEvent.press(screen.getByRole('button', { name: 'Crear grupo' }));

    expect(await screen.findByText('Creaste el grupo')).toBeTruthy();
    await jordi.sync();
    // Jordi aún no conoce a Marta: el grupo le llega como solicitud (SEC-03).
    const [conversation] = await jordi.requests('social');
    const group = await jordi.group(conversation!.peerId);
    expect(group).toMatchObject({ name: 'Piso Lleida', left: false });
    expect(group!.members).toEqual([
      { accountId: TEST_ACCOUNT.id, role: 'admin' },
      { accountId: JORDI, role: 'member' },
    ]);
  });

  test('etiquetas y permisos de los administradores', async () => {
    const id = await marta.createGroup('social', 'Piso Lleida', [LAIA, JORDI]);
    await syncAll();
    await laia.setGroupLabel(id, 'Organiza');
    await laia.sendText(id, 'social', '¿Quién puede el sábado?');
    await syncAll();
    expect((await jordi.group(id))!.labels).toEqual({ [LAIA]: 'Organiza' });

    await marta.updateGroup(id, (g) => ({
      ...g,
      settings: { ...g.settings, onlyAdminsSend: true },
    }));
    await syncAll();
    await expect(laia.sendText(id, 'social', 'Hola')).rejects.toThrow();
    await expect(jordi.updateGroup(id, (g) => ({ ...g, name: 'Mío' }))).rejects.toThrow();

    await marta.updateGroup(id, (g) => ({
      ...g,
      members: g.members.filter((m) => m.accountId !== JORDI),
    }));
    await syncAll();
    expect((await jordi.group(id))!.left).toBe(true);

    await renderRouter(routes(), { initialUrl: `/mensajes/${id}` });
    expect(await screen.findByText('Laia Giró · Organiza')).toBeTruthy();
    expect(screen.getByText('Eliminaste a Jordi Puig')).toBeTruthy();
  });

  test('quien entra en un grupo ya creado lo ve y recibe lo que se escribe después (GRP-01)', async () => {
    const id = await marta.createGroup('social', 'Piso Lleida', [LAIA]);
    await marta.updateGroup(id, (g) => ({
      ...g,
      members: [...g.members, { accountId: JORDI, role: 'member' }],
    }));
    await marta.sendText(id, 'social', 'Bienvenido, Jordi');
    await syncAll();
    expect(await jordi.group(id)).toMatchObject({ name: 'Piso Lleida', left: false });
    const texts = (await jordi.thread('social', id)).filter((m) => m.body.kind === 'text');
    expect(texts).toHaveLength(1);
  });

  test('vota en una encuesta y confirma asistencia a un evento con recordatorios', async () => {
    const id = await marta.createGroup('social', 'Piso Lleida', [LAIA]);
    await laia.sync();
    await laia.send(id, 'social', {
      kind: 'poll',
      poll: { question: '¿Qué cenamos?', options: ['Sushi', 'Pizza'], multiple: false },
    });
    const startsAt = new Date(Date.now() + 7 * 24 * 3600_000).toISOString();
    await laia.send(id, 'social', { kind: 'event', event: { title: 'Cena de Navidad', startsAt } });
    await marta.sync();

    await renderRouter(routes(), { initialUrl: `/mensajes/${id}` });
    await fireEvent.press(await screen.findByLabelText('Sushi, 0 %'));
    expect(await screen.findByLabelText('Sushi, 100 %')).toBeTruthy();
    await fireEvent.press(
      screen.getByRole('button', { name: /^Evento: Cena de Navidad\. .+\. 0 van/ }),
    );
    // Sin contestar no hay recordatorio, y no se promete (R8B-09).
    expect(await screen.findByText(/y te avisaremos/)).toBeTruthy();
    await fireEvent.press(await screen.findByRole('button', { name: 'Voy' }));
    expect(await screen.findByText('Va')).toBeTruthy();
    expect(await screen.findByText('Un día antes y una hora antes')).toBeTruthy();
    // Solo los del evento: los recordatorios para volver a la app también se programan aquí.
    const eventReminders = jest
      .mocked(Notifications.scheduleNotificationAsync)
      .mock.calls.filter(([request]) => request.identifier?.startsWith('evento-'));
    expect(eventReminders).toHaveLength(2);

    await laia.sync();
    const [poll, event] = (await laia.thread('social', id)).filter((m) => m.body.kind !== 'system');
    expect(poll!.votes).toEqual({ [TEST_ACCOUNT.id]: [0] });
    expect(event!.rsvps).toEqual({ [TEST_ACCOUNT.id]: 'yes' });
  });
});

describe('Reglas de los grupos', () => {
  const base = {
    id: '01900000-0000-8000-8000-000000000009',
    name: 'Piso',
    revision: 1,
    members: [
      { accountId: TEST_ACCOUNT.id, role: 'admin' as const },
      { accountId: JORDI, role: 'member' as const },
    ],
    settings: DEFAULT_GROUP_SETTINGS,
    labels: {},
  };
  const record: GroupRecord = { ...base, mode: 'social', left: false };
  const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 9, minute)).toISOString();
  const signed = (by: string, minute: number, change: Partial<GroupChange>, now = false) => ({
    change: { set: [], out: [], ...change },
    by,
    at: at(minute),
    id: `01900000-0000-7000-8000-0000000001${String(minute).padStart(2, '0')}`,
    now,
  });
  const boss = (accountId: string) => ({ accountId, role: 'admin' as const });
  const plain = (accountId: string) => ({ accountId, role: 'member' as const });

  test('un miembro no puede hacerse administrador, expulsar ni cambiar permisos', () => {
    expect(permits(record, signed(JORDI, 1, { set: [boss(JORDI)] }))).toBe(false);
    expect(permits(record, signed(JORDI, 1, { out: [TEST_ACCOUNT.id] }))).toBe(false);
    expect(permits(record, signed(JORDI, 1, { set: [plain(TEST_ACCOUNT.id)] }))).toBe(false);
    expect(permits(record, signed(JORDI, 1, { settings: base.settings }))).toBe(false);
    expect(permits(record, signed(TEST_ACCOUNT.id, 1, { set: [boss(JORDI)] }))).toBe(true);
  });

  test('un miembro puede añadir personas si se permite; quien no está, nada', () => {
    const adding = signed(JORDI, 1, { set: [plain(LAIA)] });
    expect(permits(record, adding)).toBe(true);
    const closed = { ...record, settings: { ...base.settings, onlyAdminsAdd: true } };
    expect(permits(closed, adding)).toBe(false);
    expect(permits(record, signed(LAIA, 1, { set: [plain(LAIA)] }))).toBe(false);
  });

  test('los cambios dan lo mismo lleguen en el orden que lleguen (GRP2-01)', () => {
    const group = { ...record, members: [...base.members, plain(LAIA)] };
    const changes = [
      signed(TEST_ACCOUNT.id, 1, { set: [boss(JORDI)] }),
      signed(TEST_ACCOUNT.id, 3, { out: [LAIA] }),
      signed(JORDI, 2, { name: 'Uno' }),
      signed(JORDI, 4, { name: 'Dos' }),
    ];
    const apply = (order: number[]) => {
      const { name, members } = order.reduce((g, i) => withChange(g, changes[i]!), group);
      return { name, members };
    };
    expect(apply([0, 1, 2, 3])).toEqual(apply([3, 2, 1, 0]));
    expect(apply([3, 2, 1, 0])).toEqual({
      name: 'Dos',
      members: [boss(TEST_ACCOUNT.id), boss(JORDI)],
    });
  });

  test('si dos administradores se expulsan a la vez, en todos los móviles queda el primero (GRP2-04)', () => {
    const group = { ...record, members: [boss(TEST_ACCOUNT.id), boss(JORDI), plain(LAIA)] };
    const first = signed(TEST_ACCOUNT.id, 1, { out: [JORDI] }, true);
    const second = signed(JORDI, 2, { out: [TEST_ACCOUNT.id] }, true);
    const receive = (order: (typeof first)[]) =>
      order
        .reduce((g, change) => (permits(g, change) ? withChange(g, change) : g), group)
        .members.map((m) => m.accountId)
        .sort();
    expect(receive([first, second])).toEqual([TEST_ACCOUNT.id, LAIA].sort());
    expect(receive([second, first])).toEqual([TEST_ACCOUNT.id, LAIA].sort());
    // Quien ya no manda no puede fingir que lo hizo antes.
    const expelled = withChange(group, second);
    expect(permits(expelled, { ...first, now: false })).toBe(false);
  });

  test('un grupo desconocido solo vale si estamos dentro y lo manda quien puede añadir (GRP-01)', () => {
    expect(allowedCreation(base, TEST_ACCOUNT.id, JORDI)).toBe(true);
    expect(allowedCreation(base, LAIA, TEST_ACCOUNT.id)).toBe(false);
    expect(allowedCreation(base, TEST_ACCOUNT.id, LAIA)).toBe(false);
    const closed = { ...base, settings: { ...base.settings, onlyAdminsAdd: true } };
    expect(allowedCreation(closed, JORDI, TEST_ACCOUNT.id)).toBe(false);
    // Recién creado, solo de un administrador.
    expect(allowedCreation({ ...base, revision: 0 }, JORDI, TEST_ACCOUNT.id)).toBe(false);
  });
});

describe('Privacidad del chat (MSG-05, MSG-06, MSG-07, MSG-33, MSG-34, MSG-40, MSG-41)', () => {
  const DAY_MS = 24 * 3600_000;

  test('los temporales se borran para los dos al vencer el plazo', async () => {
    await renderRouter(routes(), { initialUrl: `/mensajes/temporales/${LAIA}` });
    await fireEvent.press(await screen.findByText('24 horas'));
    expect(await screen.findByLabelText('24 horas')).toBeTruthy();
    await marta.sendText(LAIA, 'social', 'La clave del wifi es pájaro42');

    await laia.sync();
    expect(await laia.chat(TEST_ACCOUNT.id, 'social')).toMatchObject({ timer: 86_400 });
    const [notice, secret] = await laia.thread('social', TEST_ACCOUNT.id);
    expect(notice!.body).toMatchObject({ kind: 'system', event: 'timer', timer: 86_400 });
    expect(Date.parse(secret!.expiresAt!) - Date.parse(secret!.sentAt)).toBe(DAY_MS);

    laiaClock = DAY_MS + 1000;
    await laia.purgeExpired();
    expect((await laia.thread('social', TEST_ACCOUNT.id)).map((m) => m.body.kind)).toEqual([
      'system',
    ]);
  });

  test('una foto se ve dentro de la app y, si no se puede bajar, se vuelve a intentar', async () => {
    server.localFiles.set('file:///foto.jpg', new Uint8Array([1, 2, 3]));
    await marta.sendFile(LAIA, 'social', {
      uri: 'file:///foto.jpg',
      type: 'image',
      mime: 'image/jpeg',
      name: 'foto.jpg',
    });
    const photo = await last(marta, LAIA);
    const open = jest.spyOn(marta, 'openAttachment');
    open.mockRejectedValueOnce(new Error('sin red'));
    await renderRouter(routes(), { initialUrl: `/mensajes/archivo/${photo.id}` });
    await fireEvent.press(await screen.findByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('button', { name: 'Compartir' })).toBeTruthy();
    expect(screen.getAllByLabelText('Foto').length).toBeGreaterThan(0);
  });

  test('una foto de una sola vez se abre una vez, sin capturas, y no se reenvía', async () => {
    server.localFiles.set('file:///foto.jpg', new Uint8Array([9, 9, 9]));
    await laia.sendFile(
      TEST_ACCOUNT.id,
      'social',
      { uri: 'file:///foto.jpg', type: 'image', mime: 'image/jpeg' },
      { viewOnce: true },
    );
    await marta.sync();
    const photo = await last(marta, LAIA);
    await marta.forward(photo, LAIA);
    await laia.sync();
    expect(await laia.thread('social', TEST_ACCOUNT.id)).toHaveLength(1);

    await openChat();
    await fireEvent.press(await screen.findByRole('button', { name: 'Abrir Foto · Ver una vez' }));
    expect(await screen.findByText('Foto de una sola vez')).toBeTruthy();
    expect(screen.getByText('No se puede capturar')).toBeTruthy();
    expect(screen.getByText(/^Enviada por Laia Giró · /)).toBeTruthy();
    expect(usePreventScreenCapture).toHaveBeenCalled();
    const opened =
      'file:///cache/adjuntos/' + (photo.body.kind === 'attachment' && photo.body.attachment.id);
    expect(server.localFiles.has(opened)).toBe(true);

    await fireEvent.press(screen.getByRole('button', { name: 'Atrás' }));
    await waitFor(async () => expect((await marta.message(photo.id))!.body.kind).toBe('opened'));
    expect(server.localFiles.has(opened)).toBe(false);
    expect(await screen.findByText('Foto · Abierta')).toBeTruthy();
  });

  test('lo reenviado muchas veces se marca y solo va a un chat', async () => {
    await laia.send(TEST_ACCOUNT.id, 'social', { kind: 'text', text: 'Bulo', forwarded: 5 });
    await marta.sync();
    const rumor = await last(marta, LAIA);
    expect(forwardLimit(rumor)).toBe(1);
    expect(forwardLimit({ ...rumor, forwarded: 4 })).toBe(5);

    await openChat();
    expect(await screen.findByText('Reenviado muchas veces')).toBeTruthy();
    await renderRouter(routes(), { initialUrl: `/mensajes/nuevo?reenviar=${rumor.id}` });
    expect(
      await screen.findByText(
        'Este mensaje se ha reenviado muchas veces: solo puedes reenviarlo a un chat.',
      ),
    ).toBeTruthy();
  });

  test('un desconocido llega como solicitud y no sabe si se ha leído hasta aceptarla', async () => {
    const jordi = await server.runtime(JORDI, PROFILES);
    await jordi.sendText(TEST_ACCOUNT.id, 'social', 'Hola, vi tu publicación');
    await marta.sync();
    expect(await marta.conversations('social')).toEqual([]);

    await renderRouter(routes(), { initialUrl: '/mensajes' });
    await fireEvent.press(await screen.findByText('1 solicitud'));
    await fireEvent.press(await screen.findByText('Jordi Puig'));
    expect(await screen.findByText('Jordi Puig quiere escribirte')).toBeTruthy();
    await jordi.sync();
    expect((await last(jordi, TEST_ACCOUNT.id)).readAt).toBeUndefined();

    await fireEvent.press(screen.getByRole('button', { name: 'Aceptar' }));
    expect(await screen.findByLabelText('Mensaje')).toBeTruthy();
    expect(await marta.conversations('social')).toHaveLength(1);
  });

  test('borrar o bloquear una solicitud la quita del móvil', async () => {
    const calls = mockServer({});
    const jordi = await server.runtime(JORDI, PROFILES);
    await jordi.sendText(TEST_ACCOUNT.id, 'social', 'Compra criptomonedas');
    await marta.sync();
    await openChat(JORDI);
    await fireEvent.press(await screen.findByRole('button', { name: 'Bloquear' }));
    // Bloquear vale para toda la app: se confirma antes.
    const block = { path: '/v1/blocks', body: { accountId: JORDI } };
    expect(calls).not.toContainEqual(block);
    await fireEvent.press(await screen.findByRole('button', { name: 'Bloquear a Jordi Puig' }));
    await waitFor(() => expect(calls).toContainEqual(block));
    expect(await marta.requests('social')).toEqual([]);
    expect(await marta.thread('social', JORDI)).toEqual([]);
  });

  test('las confirmaciones de lectura son recíprocas (MSG-34)', async () => {
    await laia.sendText(TEST_ACCOUNT.id, 'social', '¿Lo has visto?');
    await marta.sync();
    await marta.markRead('social', LAIA);
    await laia.sync();
    expect((await last(laia, TEST_ACCOUNT.id)).readAt).toBeDefined();

    await renderRouter(routes(), { initialUrl: '/mensajes/privacidad' });
    expect(await screen.findByText('LUMEN no comparte cuándo estás conectado.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('switch', { name: /Confirmaciones de lectura/ }));
    await waitFor(async () => expect((await marta.preferences()).readReceipts).toBe(false));
    await laia.sendText(TEST_ACCOUNT.id, 'social', '¿Y esto?');
    await marta.sync();
    await marta.markRead('social', LAIA);
    await laia.sync();
    expect((await last(laia, TEST_ACCOUNT.id)).readAt).toBeUndefined();
  });

  test('un chat oculto solo aparece al escribir el código secreto (MSG-07)', async () => {
    await laia.sendText(TEST_ACCOUNT.id, 'social', 'Sorpresa de cumpleaños');
    await marta.sync();
    await renderRouter(routes(), { initialUrl: `/mensajes/contacto/${LAIA}` });
    await fireEvent.press(
      await screen.findByRole('switch', { name: /Ocultar este chat tras un código/ }),
    );
    await fireEvent.changeText(await screen.findByLabelText('Código secreto'), '2468');
    const again = screen.getByLabelText('Repite el código');
    // Con una errata no se guarda: nadie podría volver a abrir el chat (R4B-04).
    await fireEvent.changeText(again, '2469');
    expect(screen.getByText('Los dos códigos no coinciden.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    expect((await marta.chat(LAIA, 'social')).hidden).toBeFalsy();
    await fireEvent.changeText(again, '2468');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(async () => expect((await marta.chat(LAIA, 'social')).hidden).toBe(true));
    expect((await marta.preferences()).secretCode).not.toContain('2468');

    await renderRouter(routes(), { initialUrl: '/mensajes' });
    expect(await screen.findByText('Sin conversaciones')).toBeTruthy();
    const search = screen.getByLabelText('Buscar chats');
    await fireEvent.changeText(search, '1111');
    await fireEvent(search, 'submitEditing');
    expect(await marta.conversations('social')).toEqual([]);
    await fireEvent.changeText(search, '2468');
    await fireEvent(search, 'submitEditing');
    expect(await screen.findByText('Laia Giró')).toBeTruthy();
    expect(screen.getByText('Estás viendo los chats ocultos')).toBeTruthy();
  });

  test('denuncia con los últimos mensajes y bloquea desde el chat (MSG-40)', async () => {
    const calls = mockServer({ '/v1/messaging/reports': [{ id: JORDI }] });
    await laia.sendText(TEST_ACCOUNT.id, 'social', 'Mensaje ofensivo');
    await marta.sync();
    await openChat();
    await fireEvent(await screen.findByText('Mensaje ofensivo'), 'longPress');
    await fireEvent.press(await screen.findByText('Denunciar'));
    await fireEvent.press(await screen.findByText('Acoso'));
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar denuncia' }));

    expect(await screen.findByText('Denuncia enviada. Gracias por avisar.')).toBeTruthy();
    const report = calls.find((c) => c.path === '/v1/messaging/reports');
    expect(report?.body).toMatchObject({
      accountId: LAIA,
      reason: 'harassment',
      messages: [{ text: 'Mensaje ofensivo' }],
    });
    expect(calls).toContainEqual({ path: '/v1/blocks', body: { accountId: LAIA } });
  });
});

describe('Chats de un modo con política: Citas solo con matches (CIT-10, CIT-38)', () => {
  test('sin match no llega ni se envía; con match no es solicitud; al deshacerlo se borra', async () => {
    const matches = new Set<string>();
    const jordi = await server.runtime(JORDI, PROFILES, {
      rules: { dating: { allows: async (peerId) => matches.has(peerId) } },
    });
    await marta.sendText(JORDI, 'dating', 'Hola');
    await jordi.sync();
    expect(await jordi.conversations('dating')).toEqual([]);
    await expect(jordi.sendText(TEST_ACCOUNT.id, 'dating', 'Hola')).rejects.toThrow();

    matches.add(TEST_ACCOUNT.id);
    await marta.sendText(JORDI, 'dating', '¿Playa o montaña?');
    await jordi.sync();
    expect(await jordi.requests('dating')).toEqual([]);
    expect((await jordi.conversations('dating')).map((c) => c.peerId)).toEqual([TEST_ACCOUNT.id]);
    await marta.sendText(JORDI, 'social', 'Esto es otro modo');
    await jordi.sync();
    expect(await jordi.requests('social')).toHaveLength(1);

    matches.delete(TEST_ACCOUNT.id);
    await jordi.enforcePolicies();
    expect(await jordi.thread('dating', TEST_ACCOUNT.id)).toEqual([]);
    expect(await jordi.thread('social', TEST_ACCOUNT.id)).toHaveLength(1);
  });
});

describe('Modo con «Nadie» en quién puede escribirte (NUC-10)', () => {
  test('con «Seguidores» solo abre un chat quien te sigue', async () => {
    const jordi = await server.runtime(JORDI, PROFILES, {
      rules: { social: { open: async (peerId) => peerId === LAIA } },
    });
    const laia = await server.runtime(LAIA, PROFILES);
    await laia.sendText(JORDI, 'social', 'Te sigo');
    await marta.sendText(JORDI, 'social', 'No te sigo');
    await jordi.sync();
    expect(await jordi.thread('social', LAIA)).toHaveLength(1);
    expect(await jordi.thread('social', TEST_ACCOUNT.id)).toEqual([]);
  });

  test('quien no tiene chat no abre uno ni mete en un grupo; el chat que ya existe sigue', async () => {
    let open = true;
    const jordi = await server.runtime(JORDI, PROFILES, {
      rules: { social: { open: async () => open } },
    });
    const laia = await server.runtime(LAIA, PROFILES);
    await laia.sendText(JORDI, 'social', 'Ya nos escribíamos');
    await jordi.sync();
    open = false;

    await marta.sendText(JORDI, 'social', 'Hola, no me conoces');
    const groupId = await marta.createGroup('social', 'Grupo sin permiso', [JORDI]);
    await laia.sendText(JORDI, 'social', 'Sigo aquí');
    await jordi.sync();

    expect(await jordi.thread('social', TEST_ACCOUNT.id)).toEqual([]);
    expect(await jordi.group(groupId)).toBeNull();
    expect(await jordi.thread('social', LAIA)).toHaveLength(2);
  });
});

describe('Chat de Citas: aviso de ofensas y contenido oculto (CIT-21, CIT-22)', () => {
  beforeEach(async () => {
    marta = await server.runtime(TEST_ACCOUNT.id, PROFILES, {
      rules: { dating: { screenOffensive: true, hideMedia: true } },
    });
    await marta.accept(LAIA, 'social');
    useMessaging.setState({ status: 'ready', runtime: marta });
  });

  test('avisa antes de enviar algo ofensivo y deja editarlo o enviarlo igualmente', async () => {
    await renderRouter(routes(), { initialUrl: `/mensajes/${LAIA}?modo=dating` });
    expect(await screen.findByLabelText('Chat de Citas · Cifrado')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Mensaje'), 'Eres una ZORRA');
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar' }));
    expect(await screen.findByText('¿Seguro que quieres enviar esto?')).toBeTruthy();
    expect(await marta.thread('dating', LAIA)).toEqual([]);

    await fireEvent.press(screen.getByRole('button', { name: 'Editar' }));
    expect(screen.queryByText('¿Seguro que quieres enviar esto?')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Enviar igualmente' }));
    await waitFor(async () => expect(await marta.thread('dating', LAIA)).toHaveLength(1));
  });

  test('lo ofensivo y las fotos recibidas se ocultan hasta tocarlos', async () => {
    server.localFiles.set('file:///foto.jpg', new Uint8Array([9, 9, 9]));
    await laia.sendFile(TEST_ACCOUNT.id, 'dating', {
      uri: 'file:///foto.jpg',
      type: 'image',
      mime: 'image/jpeg',
    });
    await laia.sendText(TEST_ACCOUNT.id, 'dating', 'g1lipoyas no, gilipollas');
    await marta.sync();
    await renderRouter(routes(), { initialUrl: `/mensajes/${LAIA}?modo=dating` });
    const hidden = await screen.findByRole('button', {
      name: 'Mensaje que puede resultar ofensivo. Toca para verlo.',
    });
    expect(screen.queryByText('g1lipoyas no, gilipollas')).toBeNull();
    await fireEvent.press(hidden);
    expect(await screen.findByText('g1lipoyas no, gilipollas')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Foto o vídeo oculto. Toca para verlo.' }),
    ).toBeTruthy();
  });
});

describe('Detección de lenguaje ofensivo en el móvil', () => {
  test('palabras enteras, sin tildes, mayúsculas, letras repetidas ni números', () => {
    expect(isOffensive('Ets un IMBÈCIL')).toBe(true);
    expect(isOffensive('PUUUT4')).toBe(true);
    expect(isOffensive('send nudes pls')).toBe(true);
    expect(isOffensive('¿Computadora o portátil?')).toBe(false);
    expect(isOffensive('Disputa de la final')).toBe(false);
  });
});

describe('Llamadas de voz y vídeo (MSG-17, MSG-18)', () => {
  let media: FakeCallServer;
  let jordi: MessagingRuntime;
  const managers: CallManager[] = [];
  const callsOf = (runtime: MessagingRuntime, id: string, now?: () => Date) => {
    const manager = new CallManager({
      runtime,
      api: media.api(id),
      engine: media.engine,
      ...(now ? { now } : {}),
    });
    managers.push(manager);
    return manager;
  };
  // Una llamada a medias deja su temporizador de «deja de sonar»: se cuelga al acabar cada prueba.
  afterEach(async () => {
    await Promise.all(managers.splice(0).map((m) => m.hangUp().catch(() => undefined)));
  });
  let martaCalls: CallManager;
  let laiaCalls: CallManager;

  beforeEach(async () => {
    media = new FakeCallServer();
    jordi = await server.runtime(JORDI, PROFILES);
    martaCalls = callsOf(marta, TEST_ACCOUNT.id);
    laiaCalls = callsOf(laia, LAIA);
    useMessaging.setState({ calls: martaCalls });
  });

  test('llamada de voz desde el chat: suena, se contesta con la misma clave y se cuelga', async () => {
    await openChat();
    await fireEvent.press(await screen.findByRole('button', { name: 'Llamada de voz' }));
    await waitFor(() => expect(screen).toHavePathname('/llamada/actual'));
    expect(await screen.findByText('Llamando…')).toBeTruthy();

    await laia.sync();
    expect(laiaCalls.call).toMatchObject({
      phase: 'ringing',
      callerId: TEST_ACCOUNT.id,
      video: false,
    });
    await act(() => laiaCalls.accept());
    expect(await screen.findByText(/Cifrado de extremo a extremo/)).toBeTruthy();
    expect(screen.getAllByLabelText('Laia Giró').length).toBeGreaterThan(0);
    expect(martaCalls.call?.participants).toEqual([LAIA]);
    const keys = media.keys(martaCalls.call!.id);
    expect(keys[LAIA]).toBeDefined();
    expect(keys[LAIA]).toBe(keys[TEST_ACCOUNT.id]);

    await fireEvent.press(screen.getByRole('button', { name: 'Colgar' }));
    expect(martaCalls.call).toBeNull();
    await laia.sync();
    expect(laiaCalls.call).toBeNull();
    expect(await marta.calls()).toMatchObject([
      { peerId: LAIA, outcome: 'answered', direction: 'outgoing' },
    ]);
    expect(await laia.calls()).toMatchObject([{ peerId: TEST_ACCOUNT.id, outcome: 'answered' }]);
  });

  test('la llamada de un desconocido no suena y queda como perdida (SEG-46)', async () => {
    const jordiCalls = callsOf(jordi, JORDI);
    await jordiCalls.start(TEST_ACCOUNT.id, 'social', true);
    await marta.sync();
    expect(martaCalls.call).toBeNull();
    expect(await marta.calls()).toMatchObject([{ outcome: 'missed', direction: 'incoming' }]);
  });

  test('la llamada entrante de un contacto abre su pantalla y se puede rechazar', async () => {
    const jordiCalls = callsOf(jordi, JORDI);
    await marta.accept(JORDI, 'social');
    await renderRouter(routes(), { initialUrl: '/mensajes' });
    await act(() => jordiCalls.start(TEST_ACCOUNT.id, 'social', true));
    await act(() => marta.sync());

    await waitFor(() => expect(screen).toHavePathname('/llamada/entrante'));
    expect(await screen.findByText('Videollamada entrante')).toBeTruthy();
    expect(screen.getByText('Jordi Puig')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Rechazar' }));

    await jordi.sync();
    expect(jordiCalls.call).toBeNull();
    expect(await jordi.calls()).toMatchObject([{ outcome: 'declined' }]);
    expect(await marta.calls()).toMatchObject([{ outcome: 'declined', direction: 'incoming' }]);
  });

  test('una invitación que llega tarde no suena y queda como perdida en Llamadas', async () => {
    const late = callsOf(
      marta,
      TEST_ACCOUNT.id,
      () => new Date(Date.now() + RING_WINDOW_MS + 1000),
    );
    useMessaging.setState({ calls: late });
    await laiaCalls.start(TEST_ACCOUNT.id, 'social', false);
    await marta.sync();
    expect(late.call).toBeNull();

    await renderRouter(routes(), { initialUrl: '/mensajes/llamadas' });
    expect(await screen.findByText('Laia Giró')).toBeTruthy();
    expect(screen.getByText(/^Perdida · /)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Volver a llamar a Laia Giró' }));
    await waitFor(() => expect(screen).toHavePathname('/llamada/actual'));
  });

  test('si quien llama no llega a conectar, el otro móvil deja de sonar', async () => {
    const offline = new CallManager({
      runtime: laia,
      api: media.api(LAIA),
      // El motor falla al conectar y, como el de verdad, da la llamada por cerrada antes de avisar.
      engine: {
        ...media.engine,
        connect: ({ onDisconnected }) => {
          onDisconnected();
          return Promise.reject(new Error('sin red'));
        },
      },
    });
    await expect(offline.start(TEST_ACCOUNT.id, 'social', false)).rejects.toThrow('sin red');
    expect(offline.call).toBeNull();
    await marta.sync();
    await waitFor(async () =>
      expect(await marta.calls()).toMatchObject([
        { outcome: 'missed', endedAt: expect.any(String) },
      ]),
    );
    expect(martaCalls.call).toBeNull();
  });

  test('una llamada que nadie contesta ni cuelga deja de sonar sola', async () => {
    jest.useFakeTimers();
    try {
      await laiaCalls.start(TEST_ACCOUNT.id, 'social', false);
      await marta.sync();
      expect(martaCalls.call?.phase).toBe('ringing');
      // Aunque el aviso de colgar no llegue, cada móvil corta por su cuenta al acabar la ventana.
      await jest.advanceTimersByTimeAsync(RING_WINDOW_MS);
    } finally {
      jest.useRealTimers();
    }
    await waitFor(() => expect(martaCalls.call).toBeNull());
    expect(laiaCalls.call).toBeNull();
    expect(await marta.calls()).toMatchObject([{ outcome: 'missed' }]);
  });

  test('en otra llamada, «ocupado» solo se le dice a un contacto (SEG-46)', async () => {
    const jordiCalls = callsOf(jordi, JORDI);
    await laiaCalls.start(TEST_ACCOUNT.id, 'social', false);
    await marta.sync();
    // Jordi no es contacto de Marta: su llamada queda como perdida y él sigue esperando.
    await jordiCalls.start(TEST_ACCOUNT.id, 'social', false);
    await marta.sync();
    await jordi.sync();
    expect(jordiCalls.call?.phase).toBe('calling');
    expect(martaCalls.call?.peerId).toBe(LAIA);
    expect(await marta.calls()).toHaveLength(2);
  });

  test('en un grupo se invita a todos y la llamada sigue aunque alguien cuelgue', async () => {
    const jordiCalls = callsOf(jordi, JORDI);
    await jordi.accept(TEST_ACCOUNT.id, 'social');
    const id = await marta.createGroup('social', 'Piso Lleida', [LAIA, JORDI]);
    await laia.sync();
    await jordi.sync();
    await martaCalls.start(id, 'social', true);
    await laia.sync();
    await jordi.sync();
    expect(laiaCalls.call).toMatchObject({ peerId: id, phase: 'ringing' });
    await laiaCalls.accept();
    await jordiCalls.accept();
    expect(martaCalls.call).toMatchObject({ phase: 'active', participants: [LAIA, JORDI] });

    await jordiCalls.hangUp();
    expect(martaCalls.call?.participants).toEqual([LAIA]);
    expect(laiaCalls.call?.phase).toBe('active');
  });

  test('por enlace se entra sin clave y solo se recibe al ser admitido', async () => {
    const jordiCalls = callsOf(jordi, JORDI);
    const room = await martaCalls.createLink('social');
    await martaCalls.joinLink(room, 'social', TEST_ACCOUNT.id);
    await jordiCalls.joinLink(room, 'social', TEST_ACCOUNT.id);
    expect(jordiCalls.call?.phase).toBe('waiting');
    expect(media.keys(room)[JORDI]).toBeUndefined();

    await renderRouter(routes(), { initialUrl: '/llamada/actual' });
    expect(await screen.findByText('Jordi Puig quiere unirse')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Admitir' }));
    await jordi.sync();
    expect(jordiCalls.call?.phase).toBe('active');
    expect(media.keys(room)[JORDI]).toBe(media.keys(room)[TEST_ACCOUNT.id]);
    expect(await jordi.requests('social')).toEqual([]);
  });
});
