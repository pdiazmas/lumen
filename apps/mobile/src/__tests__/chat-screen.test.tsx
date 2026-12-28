import { router } from 'expo-router';
import { act, fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { AccessibilityInfo, Linking } from 'react-native';
import { safetyApi } from '@/api/safety';
import { backupNow, loadBackupSettings, recoveryCode } from '@/messaging/backup';
import { THREAD_PAGE, type MessagingRuntime } from '@/messaging/runtime';
import { useMessaging } from '@/messaging/state';
import { FakeMessagingServer } from '@/testing/messaging';
import { mockServer, routes, signedIn, TEST_ACCOUNT } from '@/testing/router';

jest.mock('react-native', () => {
  const rn = jest.requireActual('react-native');
  rn.Platform.OS = 'ios';
  return rn;
});

const ME = TEST_ACCOUNT.id;
const [AINA, BIEL] = [2, 3].map((n) => `01900000-0000-7000-8000-00000000000${n}`) as [
  string,
  string,
];
const PROFILES = [
  { accountId: ME, username: 'yo', displayName: 'Marta', verified: false },
  { accountId: AINA, username: 'aina', displayName: 'Aina', verified: false },
  { accountId: BIEL, username: 'biel', displayName: 'Biel', verified: false },
];

let server: FakeMessagingServer;
let mine: MessagingRuntime;
let aina: MessagingRuntime;

beforeEach(async () => {
  signedIn();
  mockServer({});
  server = new FakeMessagingServer();
  [mine, aina] = await Promise.all([server.runtime(ME, PROFILES), server.runtime(AINA, PROFILES)]);
  await Promise.all([mine.accept(AINA, 'social'), aina.accept(ME, 'social')]);
  useMessaging.setState({ status: 'ready', runtime: mine });
});

const receive = async (...texts: string[]) => {
  for (const text of texts) await aina.sendText(ME, 'social', text);
  await mine.sync();
};
const open = (path = AINA) => renderRouter(routes(), { initialUrl: `/mensajes/${path}` });
const writing = () => screen.getByLabelText('Mensaje');

describe('Conversación', () => {
  test('un historial largo se abre por el final y lo anterior se pide', async () => {
    await receive(...Array.from({ length: THREAD_PAGE + 5 }, (_, i) => `m${i}.`));
    await open();
    expect(await screen.findByText(`m${THREAD_PAGE + 4}.`)).toBeTruthy();
    expect(screen.queryByText('m0.')).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Mensajes anteriores' }));
    expect(await screen.findByText('m0.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Mensajes anteriores' })).toBeNull();
    // El día va una vez, no en cada mensaje.
    expect(screen.getAllByText('Hoy')).toHaveLength(1);
  });

  test('las acciones de una respuesta o de una foto llegan al lector de pantalla (A11Y-01)', async () => {
    await receive('Hola');
    const [first] = await mine.thread('social', AINA);
    await mine.sendText(AINA, 'social', 'Respuesta', first!.id);
    server.localFiles.set('f:1', new Uint8Array(10));
    await aina.sendFile(ME, 'social', { uri: 'f:1', type: 'image', mime: 'image/jpeg' });
    await mine.sync();
    await open();
    await screen.findByText('Respuesta');
    const elements = screen.root!.queryAll((node) => !!node.props.accessibilityActions);
    expect(elements).toHaveLength(3);
    expect(elements.filter((node) => node.props.accessible === false)).toEqual([]);
  });

  test('el lector de pantalla dice lo que llega, pero no lo que ya estaba (A11Y-02)', async () => {
    const say = jest.spyOn(AccessibilityInfo, 'announceForAccessibilityWithOptions');
    await receive('Antiguo');
    await open();
    await screen.findByText('Antiguo');
    say.mockClear();
    await act(() => receive('Nuevo'));
    await screen.findByText('Nuevo');
    expect(say.mock.calls).toEqual([['Aina: Nuevo', { queue: true }]]);
  });

  test('lo que se deja a medio escribir se guarda, se ve en la bandeja y vuelve', async () => {
    await receive('Hola');
    await open();
    await fireEvent.changeText(await screen.findByLabelText('Mensaje'), 'Mañana te');
    await fireEvent.press(screen.getByRole('button', { name: 'Atrás' }));
    await waitFor(async () => expect(await mine.draft(AINA, 'social')).toBe('Mañana te'));
    await renderRouter(routes(), { initialUrl: '/mensajes' });
    expect(await screen.findByText('Borrador: Mañana te')).toBeTruthy();
  });

  test('editar aparta lo que se escribía y al cancelar vuelve', async () => {
    await mine.sendText(AINA, 'social', 'Enviado');
    await open();
    await fireEvent.changeText(await screen.findByLabelText('Mensaje'), 'a medias');
    await fireEvent(await screen.findByText('Enviado'), 'longPress');
    await fireEvent.press(await screen.findByText('Editar'));
    await waitFor(() => expect(writing().props.value).toBe('Enviado'));
    await fireEvent.press(screen.getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(writing().props.value).toBe('a medias'));
  });

  test('un pendiente rechazado se toca para reintentarlo', async () => {
    server.offline = true;
    await mine.sendText(AINA, 'social', 'Sin red');
    server.offline = false;
    server.refuses.add(AINA);
    await mine.flushPending();
    server.refuses.clear();
    await open();
    await fireEvent.press(await screen.findByText('Sin red'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Reintentar' }));
    await waitFor(async () => expect(await mine.pendingIn(AINA, 'social')).toEqual([]));
    await aina.sync();
    expect(await aina.thread('social', ME)).toHaveLength(1);
  });

  test('el campo se vacía al pulsar y lo que se teclea mientras sale no se pierde (REG2-05)', async () => {
    let answer!: () => void;
    const gate = new Promise<void>((r) => (answer = r));
    const send = mine.sendText.bind(mine);
    jest.spyOn(mine, 'sendText').mockImplementation(async (...args) => {
      await gate;
      return send(...args);
    });
    await open();
    await fireEvent.changeText(await screen.findByLabelText('Mensaje'), 'Primero');
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar' }));
    expect(writing().props.value).toBe('');
    await fireEvent.changeText(writing(), 'Segundo a medias');
    await act(async () => answer());
    expect(await screen.findByText('Primero')).toBeTruthy();
    expect(writing().props.value).toBe('Segundo a medias');
  });

  test('una foto de alguien sin aceptar no se baja sola (SEC2-11)', async () => {
    const biel = await server.runtime(BIEL, PROFILES);
    server.localFiles.set('f:1', new Uint8Array(10));
    await biel.sendFile(ME, 'social', { uri: 'f:1', type: 'image', mime: 'image/jpeg' });
    await mine.sync();
    const opening = jest.spyOn(mine, 'openAttachment');
    await open(BIEL);
    const photo = await screen.findByRole('button', { name: 'Abrir Foto' });
    expect(opening).not.toHaveBeenCalled();
    await fireEvent.press(photo);
    await waitFor(() => expect(opening).toHaveBeenCalledTimes(1));
  });

  test('pasados 15 minutos no se edita y se dice', async () => {
    await mine.sendText(AINA, 'social', 'Enviado');
    const [message] = await mine.thread('social', AINA);
    const old = { ...message!, sentAt: new Date(Date.now() - 16 * 60_000).toISOString() };
    await expect(mine.edit(old, 'Tarde')).rejects.toThrow('Fuera del plazo');
  });
});

describe('Chats ocultos (MSG-07)', () => {
  test('piden el código también si se llega por otro camino, y al salir se vuelven a ocultar', async () => {
    await receive('Secreto');
    await mine.setSecretCode('2468');
    await mine.setHidden(AINA, 'social', true);
    await open();
    expect(await screen.findByText('Este chat está oculto')).toBeTruthy();
    expect(screen.queryByText('Secreto')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Código secreto'), '1111');
    await fireEvent.press(screen.getByRole('button', { name: 'Ver' }));
    expect(await screen.findByText('El código no es ese.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Código secreto'), '2468');
    await fireEvent.press(screen.getByRole('button', { name: 'Ver' }));
    expect(await screen.findByText('Secreto')).toBeTruthy();
    await act(async () => mine.hideAgain());
    expect(await screen.findByText('Este chat está oculto')).toBeTruthy();
  });

  test('cambiar el código exige el actual', async () => {
    await mine.setSecretCode('2468');
    await open('privacidad');
    await fireEvent.press(await screen.findByText('Cambiar el código de los chats ocultos'));
    await fireEvent.changeText(screen.getByLabelText('Código actual'), '0000');
    await fireEvent.changeText(screen.getByLabelText('Código nuevo'), '13579');
    await fireEvent.changeText(screen.getByLabelText('Repite el código'), '13579');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    expect(await screen.findByText('El código no es ese.')).toBeTruthy();
    expect(await mine.reveal('13579')).toBe(false);
    await fireEvent.changeText(screen.getByLabelText('Código actual'), '2468');
    await fireEvent.press(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(async () => expect(await mine.reveal('13579')).toBe(true));
  });

  test('quien olvida el código solo puede borrar los chats ocultos, y crea otro', async () => {
    await server.runtime(BIEL, PROFILES);
    await mine.setSecretCode('2468');
    await mine.sendText(AINA, 'social', 'Secreto');
    await mine.sendText(BIEL, 'social', 'A la vista');
    await mine.setHidden(AINA, 'social', true);
    await open('privacidad');
    await fireEvent.press(await screen.findByText('He olvidado el código'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Borrar los chats ocultos' }));
    await waitFor(async () => expect((await mine.preferences()).secretCode).toBeUndefined());
    expect(await mine.thread('social', AINA)).toEqual([]);
    expect(await mine.thread('social', BIEL)).toHaveLength(1);
    // Lo que se escriba después ya no queda escondido detrás de un código que no existe.
    expect((await mine.chat(AINA, 'social')).hidden).toBe(false);
    await waitFor(() => expect(screen.queryByText('He olvidado el código')).toBeNull());
  });
});

describe('Bandeja', () => {
  test('dice cuántos hay sin leer y distingue «no hay» de «no coincide»', async () => {
    await receive('Uno', 'Dos');
    await renderRouter(routes(), { initialUrl: '/mensajes' });
    expect(await screen.findByLabelText(/^Aina\. 2 mensajes sin leer\. Dos\. /)).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Buscar chats'), 'zzz');
    expect(await screen.findByText('Ningún chat con ese texto')).toBeTruthy();
  });

  test('si el directorio no contesta no se dice que no hay nadie', async () => {
    mockServer({ '/v1/directory': [{ status: 500, body: {} }] });
    await open('nuevo');
    await fireEvent.changeText(screen.getByLabelText('Buscar por nombre o @usuario'), 'aina');
    expect(await screen.findByText('No se ha podido cargar')).toBeTruthy();
    expect(screen.queryByText('No hemos encontrado a nadie')).toBeNull();
  });
});

describe('Grupos', () => {
  test('la solicitud dice quién te ha añadido y bloquear pide confirmación', async () => {
    const biel = await server.runtime(BIEL, PROFILES);
    const id = await biel.createGroup('social', 'Ofertas', [ME]);
    await mine.sync();
    await open(id);
    expect(await screen.findByText('Biel te ha añadido a «Ofertas»')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Bloquear' }));
    expect(await screen.findByRole('button', { name: 'Bloquear a Biel' })).toBeTruthy();
  });

  test('si un miembro cambia de móvil, los demás lo reciben y lo suyo sale al aceptarlo', async () => {
    const biel = await server.runtime(BIEL, PROFILES);
    const id = await mine.createGroup('social', 'Piso', [AINA, BIEL]);
    await Promise.all([aina.sync(), biel.sync()]);
    const again = await server.runtime(BIEL, PROFILES);
    await mine.sendText(id, 'social', 'Hola a todos');
    await aina.sync();
    expect((await aina.thread('social', id)).at(-1)!.body).toEqual({
      kind: 'text',
      text: 'Hola a todos',
    });
    expect(await mine.pendingIn(id, 'social')).toEqual([]);
    expect([...mine.identityChanges]).toEqual([BIEL]);
    const inbox = () => server.waitingFor(BIEL);
    const before = inbox();
    await mine.acceptIdentity(BIEL);
    expect(inbox()).toBeGreaterThan(before);
    await again.sync();
    expect(mine.identityChanges.size).toBe(0);
  });

  test('expulsar se confirma', async () => {
    const id = await mine.createGroup('social', 'Piso', [AINA]);
    await open(`grupo/${id}`);
    await fireEvent.press(await screen.findByText('Aina'));
    await fireEvent.press(await screen.findByText('Eliminar del grupo'));
    expect((await mine.group(id))!.members).toHaveLength(2);
    expect(await screen.findByText('¿Eliminar a Aina del grupo?')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Eliminar del grupo' }));
    await waitFor(async () => expect((await mine.group(id))!.members).toHaveLength(1));
  });
});

describe('Enlaces de un chat', () => {
  const url = 'https://aina.example/fotos';
  const link = () => screen.findByRole('link', { name: url });

  test('una dirección se abre diciendo antes a qué sitio lleva', async () => {
    const opened = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    await receive(`Mira ${url}.`);
    await open();
    await fireEvent.press(await link());
    expect(await screen.findByText(/^Lleva a aina\.example, fuera de LUMEN/)).toBeTruthy();
    expect(opened).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Abrir enlace' }));
    expect(opened).toHaveBeenCalledWith(url);
  });

  test('un enlace de LUMEN abre su pantalla, sin avisos de que sale fuera (V5-01)', async () => {
    await receive('Pide aquí: lumen://comida/grupo/0190');
    await open();
    await fireEvent.press(await screen.findByRole('link', { name: 'lumen://comida/grupo/0190' }));
    expect(await screen.findByRole('header', { name: 'Pedido de grupo' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Abrir enlace' })).toBeNull();
  });

  test('en una solicitud la dirección se lee, pero no se puede tocar', async () => {
    const biel = await server.runtime(BIEL, PROFILES);
    await biel.sendText(ME, 'social', `Mira ${url}`);
    await mine.sync();
    await open(BIEL);
    expect(await screen.findByText(`Mira ${url}`)).toBeTruthy();
    expect(screen.queryByRole('link')).toBeNull();
  });
});

describe('Ver una vez (MSG-05)', () => {
  test('si no se ha podido abrir no se da por vista y se puede reintentar', async () => {
    server.localFiles.set('f:1', new Uint8Array([1]));
    const file = { uri: 'f:1', type: 'image', mime: 'image/jpeg' } as const;
    await aina.sendFile(ME, 'social', file, { viewOnce: true });
    await mine.sync();
    const [message] = await mine.thread('social', AINA);
    jest.spyOn(mine, 'openViewOnce').mockRejectedValueOnce(new Error('sin red'));
    await open(`una-vez/${message!.id}`);
    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    expect((await mine.message(message!.id))!.body.kind).toBe('attachment');
    await fireEvent.press(retry);
    expect(await screen.findByText('No se puede capturar')).toBeTruthy();
    // Cuenta como vista mientras se ve: cerrar la app no da otra oportunidad.
    expect((await mine.message(message!.id))!.body.kind).toBe('opened');
  });
});

describe('Copia de seguridad (MSG-28)', () => {
  const BACKUP = '/v1/messaging/backup';
  /** Un servidor con una copia o ninguna, y con la red cortada si se pide. */
  const backupServer = () => {
    const state = { stored: null as Uint8Array | null, offline: false };
    global.fetch = jest.fn(async (url: string, init?: { method?: string; body?: Uint8Array }) => {
      if (state.offline) throw new TypeError('Network request failed');
      const { pathname } = new URL(url);
      if (init?.method === 'PUT') state.stored = init.body!;
      if (init?.method === 'DELETE') state.stored = null;
      const backup = state.stored && {
        updatedAt: new Date(state.stored.length).toISOString(),
        size: state.stored.length,
      };
      const info = pathname === `${BACKUP}/info`;
      return {
        ok: true,
        status: info ? 200 : 204,
        json: async () => ({ backup }),
        arrayBuffer: async () => state.stored!.buffer,
      };
    }) as unknown as typeof fetch;
    return state;
  };
  const restore = async (code: string) => {
    await fireEvent.changeText(screen.getByLabelText('Código de la copia'), code);
    await fireEvent.press(screen.getByRole('button', { name: 'Recuperar una copia' }));
  };

  test('no se confunde un código malo con no tener copia ni con no tener red', async () => {
    const state = backupServer();
    await open('copia');
    expect(await screen.findByText('Aún no hay copia')).toBeTruthy();
    await restore('no es');
    expect(await screen.findByText('El código no abre la copia.')).toBeTruthy();
    const good = recoveryCode((await loadBackupSettings(ME)).key);
    await restore(good);
    expect(await screen.findByText('No hay ninguna copia en esta cuenta.')).toBeTruthy();
    state.offline = true;
    await restore(good);
    await waitFor(() =>
      expect(screen.queryByText('No hay ninguna copia en esta cuenta.')).toBeNull(),
    );
    expect(screen.queryByText('El código no abre la copia.')).toBeNull();
  });

  test('la copia de otro móvil no se pisa sin confirmarlo, y cada cuenta tiene su clave', async () => {
    const state = backupServer();
    // El móvil anterior, con su propia clave, dejó una copia de esta misma cuenta.
    await receive('Del móvil viejo');
    await backupNow(mine);
    const theirs = state.stored;
    const { clear } = await import('@/state/secureValue').then(({ secureValue }) =>
      secureValue(`lumen.messaging.backup.${ME}`),
    );
    await clear();
    await mine.noteBackup(undefined);
    await open('copia');
    expect(await screen.findByText('Hay una copia de otro móvil')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Hacer copia ahora' }));
    expect(state.stored).toBe(theirs);
    await fireEvent.press(
      await screen.findByRole('button', { name: 'Sustituir la copia anterior' }),
    );
    expect(await screen.findByText('Copia hecha')).toBeTruthy();
    expect(state.stored).not.toBe(theirs);
    const keys = await Promise.all([ME, AINA].map((id) => loadBackupSettings(id)));
    expect(keys[0]!.key).not.toBe(keys[1]!.key);
  });

  test('la copia se puede borrar, y deja de hacerse sola (ADJ2-15)', async () => {
    const state = backupServer();
    await backupNow(mine);
    await open('copia');
    await fireEvent.press(await screen.findByRole('button', { name: 'Borrar la copia' }));
    await fireEvent.press(
      (await screen.findAllByRole('button', { name: 'Borrar la copia' })).at(-1)!,
    );
    expect(await screen.findByText('Aún no hay copia')).toBeTruthy();
    expect(state.stored).toBeNull();
    expect((await loadBackupSettings(ME)).auto).toBe(false);
  });

  test('la clave de antes solo se la queda la cuenta cuya copia abre (REG2-16)', async () => {
    backupServer();
    const { secureValue } = await import('@/state/secureValue');
    await backupNow(mine);
    const old = await loadBackupSettings(ME);
    await secureValue(`lumen.messaging.backup.${ME}`).clear();
    await secureValue<typeof old>('lumen.messaging.backup').save(old);
    // Entra primero otra cuenta del mismo móvil: ni la recibe ni la ve.
    expect((await loadBackupSettings(BIEL)).key).not.toBe(old.key);
    expect((await loadBackupSettings(ME)).key).toBe(old.key);
  });
});

describe('Con el chat debajo de otra pantalla', () => {
  const settled = () => act(() => new Promise<void>((r) => setTimeout(r, 300)));

  test('lo que llega no cuenta como leído hasta volver (R6B-02)', async () => {
    await receive('uno');
    await open();
    await screen.findByText('uno');
    await act(async () => router.push(`/mensajes/contacto/${AINA}?modo=social`));
    await act(() => receive('dos'));
    await settled();
    expect((await mine.conversations('social'))[0]?.unread).toBe(1);
    await act(async () => router.back());
    await waitFor(async () => expect((await mine.conversations('social'))[0]?.unread).toBe(0));
  });

  test('al eliminar el chat no vuelve lo que se estaba escribiendo (R6B-03)', async () => {
    await receive('uno');
    await open();
    await screen.findByText('uno');
    await fireEvent.changeText(writing(), 'a medias');
    await act(() => mine.saveDraft(AINA, 'social', 'a medias'));
    await act(() => mine.forget('social', AINA));
    await settled();
    expect(writing().props.value).toBe('');
    await act(async () => screen.unmount());
    expect(await mine.draft(AINA, 'social')).toBe('');
  });

  test('una foto de una sola vez de un chat oculto pide el código (R6B-07)', async () => {
    server.localFiles.set('file:///f.jpg', new Uint8Array([1, 2, 3]));
    const photo = { uri: 'file:///f.jpg', type: 'image' as const, mime: 'image/jpeg' };
    await aina.sendFile(ME, 'social', photo, { viewOnce: true });
    await receive('para reenviar');
    const [once, text] = await mine.thread('social', AINA);
    await mine.setSecretCode('1234');
    await mine.setHidden(AINA, 'social', true);
    await open(`una-vez/${once!.id}`);
    expect(await screen.findByLabelText('Código secreto')).toBeTruthy();
    await act(async () => router.replace(`/mensajes/nuevo?reenviar=${text!.id}`));
    expect(await screen.findByLabelText('Código secreto')).toBeTruthy();
    expect((await mine.message(once!.id))!.body.kind).toBe('attachment');
  });
});

describe('Cuando algo falla o ya no está', () => {
  test('reenviar a varios: uno falla, a los demás les llega, y repetir no añade copias (R8B-01)', async () => {
    await receive('para reenviar');
    // Biel no ha abierto LUMEN en ningún móvil. Va antes que Aina en la lista.
    await mine.accept(BIEL, 'social');
    await mine.sendText(BIEL, 'social', 'x').catch(() => undefined);
    const [m] = await mine.thread('social', AINA);
    await open(`nuevo?reenviar=${m!.id}`);
    await fireEvent.press(await screen.findByRole('button', { name: /^Biel/ }));
    await fireEvent.press(await screen.findByRole('button', { name: /^Aina/ }));
    const send = () => fireEvent.press(screen.getByRole('button', { name: /^Reenviar$/ }));
    await send();
    expect(await screen.findByText(/^Biel: .*no ha abierto LUMEN/)).toBeTruthy();
    await send();
    await waitFor(async () => expect(await mine.pendingIn(BIEL, 'social')).toHaveLength(2));
    await aina.sync();
    expect(await aina.thread('social', ME)).toHaveLength(2);
  });

  test('la bandeja dice que un mensaje rechazado no se ha enviado (R8B-02)', async () => {
    await mine.accept(BIEL, 'social');
    await mine.sendText(BIEL, 'social', 'hola').catch(() => undefined);
    await renderRouter(routes(), { initialUrl: '/mensajes' });
    expect(await screen.findByText(/^No enviado · /)).toBeTruthy();
    expect(screen.queryByText(/^Pendiente · /)).toBeNull();
  });

  test('la ficha de una cuenta que ya no está deja borrar el chat y denunciar (R8B-03)', async () => {
    await open('contacto/01900000-0000-7000-8000-000000000009?modo=social');
    expect(await screen.findByText('Cuenta no disponible')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Eliminar el chat' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Denunciar' })).toBeTruthy();
  });

  test.each(['evento', 'archivo', 'una-vez', 'grupo'])(
    '%s que ya no está: se dice (R8B-04)',
    async (kind) => {
      await open(`${kind}/01900000-0000-7000-8000-000000000009?modo=social`);
      expect(await screen.findByText('Esto ya no está en tu móvil')).toBeTruthy();
    },
  );
});

describe('Lo que se queda de una acción anterior', () => {
  afterEach(() => jest.restoreAllMocks());

  test('cancelar un borrado no lo deja preguntado en los demás mensajes (R9B-01)', async () => {
    await receive('de Aina');
    await mine.sendText(AINA, 'social', 'mío');
    await open();
    await fireEvent(await screen.findByText('mío'), 'longPress');
    await fireEvent.press(await screen.findByText('Borrar para todos'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Cancelar' }));
    await fireEvent(screen.getByText('de Aina'), 'longPress');
    expect(await screen.findByText('Responder')).toBeTruthy();
    expect(screen.queryByText('¿Borrar para todos?')).toBeNull();
  });

  test('a quien se tiene bloqueado no se le escribe, y la ficha dice cómo desbloquear (R9B-02)', async () => {
    const [accountId, blockedAt] = [AINA, new Date().toISOString()];
    const aina = { accountId, username: 'aina', displayName: 'Aina', blockedAt };
    jest.spyOn(safetyApi, 'blocked').mockResolvedValue([aina]);
    await receive('Hola');
    await open();
    expect(await screen.findByText('Has bloqueado a Aina.')).toBeTruthy();
    expect(screen.queryByLabelText('Mensaje')).toBeNull();
    // Tampoco se le llama: fallaría culpando a la conexión (R10B-03).
    expect(screen.queryByRole('button', { name: 'Llamada de voz' })).toBeNull();
    // Tocar el nombre también abre la ficha.
    await fireEvent.press(screen.getByRole('header', { name: 'Aina' }));
    expect(await screen.findByText('Personas bloqueadas')).toBeTruthy();
    expect(screen.queryByText('Bloquear a Aina')).toBeNull();
  });

  test('un texto que sale quita el error de lo anterior (R9B-03)', async () => {
    await receive('Hola');
    await open();
    jest.spyOn(mine, 'send').mockRejectedValueOnce(new Error('sin sitio'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Adjuntar' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Encuesta' }));
    await fireEvent.changeText(
      await screen.findByLabelText('Pregunta', {}, { timeout: 3000 }),
      '¿Pizza?',
    );
    await fireEvent.changeText(screen.getByLabelText('Opción 1'), 'Sí');
    await fireEvent.changeText(screen.getByLabelText('Opción 2'), 'No');
    await fireEvent.press(screen.getByRole('button', { name: /^Enviar/ }));
    expect(await screen.findByText(/^No se ha enviado/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar' }));
    expect(await screen.findByText(/^No se ha enviado/)).toBeTruthy();
    await fireEvent.changeText(writing(), 'esto sale');
    await fireEvent.press(screen.getByRole('button', { name: 'Enviar' }));
    expect(await screen.findByText('esto sale')).toBeTruthy();
    expect(screen.queryByText(/^No se ha enviado/)).toBeNull();
  });

  test('en Citas no se invita a escribir a quien no es un match (R9B-04)', async () => {
    const rules = { dating: { allows: async () => false } };
    const runtime = await server.runtime(ME, PROFILES, { rules });
    useMessaging.setState({ status: 'ready', runtime });
    await open('nuevo?modo=dating');
    // Puede haber matches a los que aún no se ha escrito: se dice dónde están (R10B-01).
    expect(await screen.findByRole('button', { name: 'Ver matches' })).toBeTruthy();
    expect(screen.queryByLabelText('Buscar por nombre o @usuario')).toBeNull();
    expect(screen.queryByText('Nuevo grupo')).toBeNull();
  });

  test('al abrir un chat se ve dónde empieza lo nuevo', async () => {
    await receive('ya leído');
    await mine.markRead('social', AINA);
    await receive('nuevo');
    await open();
    expect(await screen.findByText('Mensajes nuevos')).toBeTruthy();
    // Sigue ahí aunque ya conste como leído, y va delante del primero.
    await waitFor(async () =>
      expect((await mine.thread('social', AINA)).every((m) => m.read)).toBe(true),
    );
    const shown = screen.getAllByText(/^(ya leído|Mensajes nuevos|nuevo)$/);
    expect(shown.flatMap((node) => node.props.children)).toEqual([
      'ya leído',
      'Mensajes nuevos',
      'nuevo',
    ]);
  });
});
