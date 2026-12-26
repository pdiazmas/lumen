import { Alert } from 'react-native';
import { act, fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { CallManager, RING_WINDOW_MS } from '@/calls/manager';
import type { CallEngine, CallSession, ConnectOptions } from '@/calls/engine';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging } from '@/messaging/state';
import { FakeCallServer } from '@/testing/calls';
import { FakeMessagingServer } from '@/testing/messaging';
import { routes, signedIn, TEST_ACCOUNT } from '@/testing/router';

jest.mock('react-native', () => {
  const rn = jest.requireActual('react-native');
  rn.Platform.OS = 'ios';
  return rn;
});
const ME = TEST_ACCOUNT.id;
const LAIA = '01900000-0000-7000-8000-000000000002';
const JORDI = '01900000-0000-7000-8000-000000000003';
const P = (accountId: string, username: string, displayName: string) => ({
  accountId,
  username,
  displayName,
  verified: false,
});
const PROFILES = [
  P(ME, 'martasoler', 'Marta Soler'),
  P(LAIA, 'laiagiro', 'Laia Giró'),
  P(JORDI, 'jordipuig', 'Jordi Puig'),
];

let server: FakeMessagingServer,
  marta: MessagingRuntime,
  laia: MessagingRuntime,
  jordi: MessagingRuntime;
let media: FakeCallServer, M: CallManager, L: CallManager, J: CallManager;
const all: CallManager[] = [];
const mk = (
  runtime: MessagingRuntime,
  id: string,
  engine: CallEngine = media.engine,
  api = media.api(id),
) => {
  const m = new CallManager({ runtime, api, engine });
  all.push(m);
  return m;
};
/** Motor cuya conexión tarda hasta que se suelta; apunta el estado real de micro/cámara y si se sale. */
function slow() {
  const log = {
    mic: null as boolean | null,
    cam: null as boolean | null,
    left: false,
    opened: false,
  };
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  let started!: () => void;
  const connecting = new Promise<void>((r) => (started = r));
  let options!: ConnectOptions;
  const engine: CallEngine = {
    ...media.engine,
    connect: async (o) => {
      options = o;
      started();
      await gate;
      const inner = await media.engine.connect(o);
      log.opened = true;
      const on = o.wants();
      log.mic = on.microphone;
      log.cam = on.camera;
      const s: CallSession = {
        ...inner,
        setMicrophone: async (on) => void (log.mic = on),
        setCamera: async (on) => void (log.cam = on),
        leave: async () => {
          log.left = true;
          log.mic = false;
          log.cam = false;
          await inner.leave();
        },
      };
      return s;
    },
  };
  return {
    engine,
    log,
    release,
    connecting,
    get options() {
      return options;
    },
  };
}
const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const syncAll = async () => {
  for (const r of [marta, laia, jordi, marta, laia, jordi]) await r.sync();
  await tick();
};

/** Marta abre una sala por enlace y admite a Jordi. */
const roomWithJordi = async () => {
  const room = await M.createLink('social');
  await M.joinLink(room, 'social', ME);
  await J.joinLink(room, 'social', ME);
  await M.admit(JORDI);
  await jordi.sync();
  await tick();
  return room;
};
/** Marta llama a un grupo con Laia y Jordi, y el móvil de Laia suena. */
const ringingGroup = async () => {
  const g = await marta.createGroup('social', 'Piso', [LAIA, JORDI]);
  await laia.sync();
  await jordi.sync();
  await M.start(g, 'social', false);
  await laia.sync();
  await tick();
};

beforeEach(async () => {
  signedIn();
  server = new FakeMessagingServer();
  media = new FakeCallServer();
  marta = await server.runtime(ME, PROFILES);
  laia = await server.runtime(LAIA, PROFILES);
  jordi = await server.runtime(JORDI, PROFILES);
  await marta.accept(LAIA, 'social');
  await laia.accept(ME, 'social');
  M = mk(marta, ME);
  L = mk(laia, LAIA);
  J = mk(jordi, JORDI);
  useMessaging.setState({ status: 'ready', runtime: marta, calls: M });
});
afterEach(async () => {
  server.offline = false;
  await Promise.all(all.splice(0).map((m) => m.hangUp().catch(() => undefined)));
});

test('aceptar y colgar mientras conecta: no queda micrófono abierto', async () => {
  const s = slow();
  const m = mk(marta, ME, s.engine);
  await L.start(ME, 'social', false);
  await marta.sync();
  await tick();
  const p = m.accept().catch(() => undefined);
  await s.connecting;
  await m.hangUp();
  s.release();
  await p;
  await tick();
  expect(m.call).toBeNull();
  expect(s.log).toMatchObject({ mic: false, left: true });
});
test('el otro está ocupado mientras yo conecto: no queda micrófono abierto', async () => {
  await J.start(LAIA, 'social', false).catch(() => undefined);
  // Laia ya está en otra llamada
  await L.hangUp();
  await laia.accept(JORDI, 'social');
  await J.hangUp();
  await J.start(LAIA, 'social', false);
  await laia.sync();
  await tick();
  expect(L.call).not.toBeNull();
  const s = slow();
  const m = mk(marta, ME, s.engine);
  const p = m.start(LAIA, 'social', false).catch(() => undefined);
  await s.connecting;
  await laia.sync();
  await tick();
  await marta.sync();
  await tick();
  expect(m.call).toBeNull();
  s.release();
  await p;
  await tick();
  expect(s.log).toMatchObject({ mic: false, left: true });
});
test('silenciar mientras conecta deja el micrófono apagado de verdad', async () => {
  const s = slow();
  const m = mk(marta, ME, s.engine);
  await L.start(ME, 'social', true);
  await marta.sync();
  await tick();
  const p = m.accept();
  await s.connecting;
  await m.toggleMute();
  await m.toggleCamera();
  s.release();
  await p;
  expect(m.call).toMatchObject({ muted: true, cameraOn: false });
  expect(s.log).toMatchObject({ mic: false, cam: false });
});
test('aceptar y que falle la conexión: la llamada se cierra y quien llama se entera', async () => {
  const bad = { ...media.engine, connect: () => Promise.reject(new Error('sin micro')) };
  const m = mk(marta, ME, bad);
  await L.start(ME, 'social', false);
  await marta.sync();
  await tick();
  await m.accept().catch(() => undefined);
  await laia.sync();
  await tick();
  const state = {
    yo: m.call?.phase ?? null,
    desde: !!m.call?.connectedAt,
    ella: L.call?.phase ?? null,
  };
  await m.hangUp();
  await laia.sync();
  await tick();
  expect({
    ...state,
    ellaTrasColgar: L.call?.phase ?? null,
    registro: (await marta.calls())[0]?.outcome,
  }).toEqual({ yo: null, desde: false, ella: null, ellaTrasColgar: null, registro: 'missed' });
});
test('enlace caducado: después se puede volver a llamar', async () => {
  await expect(
    M.joinLink('01900000-0000-7000-8000-0000000000ff', 'social', LAIA),
  ).rejects.toThrow();
  expect(M.call).toBeNull();
  await M.start(LAIA, 'social', false);
});
test('enlace caducado: tras él, una llamada entrante suena', async () => {
  await M.joinLink('01900000-0000-7000-8000-0000000000ff', 'social', LAIA).catch(() => undefined);
  await L.start(ME, 'social', false);
  await syncAll();
  expect(M.call?.phase).toBe('ringing');
});
test('una clave de quien no creó la sala no vale', async () => {
  const room = await M.createLink('social');
  await M.joinLink(room, 'social', ME);
  await J.joinLink(room, 'social', ME);
  expect(J.call?.phase).toBe('waiting');
  const evil = Buffer.alloc(32, 7).toString('base64');
  await laia.send(JORDI, 'social', {
    kind: 'call',
    callId: room,
    action: 'key',
    video: true,
    key: evil,
  });
  await jordi.sync();
  await tick();
  expect({ fase: J.call?.phase, clave: media.keys(room)[JORDI] }).toEqual({
    fase: 'waiting',
    clave: undefined,
  });
});
test('desconocido suena metiéndote en un grupo', async () => {
  const g = await jordi.createGroup('social', 'Grupo', [ME]);
  await marta.sync();
  await J.start(g, 'social', false);
  await marta.sync();
  await tick();
  expect(M.call).toBeNull();
});
test('un admitido que sale y vuelve no se convierte en anfitrión', async () => {
  const room = await roomWithJordi();
  expect(J.call?.phase).toBe('active');
  await J.hangUp();
  await J.joinLink(room, 'social', ME);
  await L.joinLink(room, 'social', ME);
  await tick();
  expect(J.call?.waiting).toEqual([]);
});
test('una clave colada antes de entrar en un enlace ajeno no se usa (SEC2-05)', async () => {
  const room = await M.createLink('social');
  await M.joinLink(room, 'social', ME);
  // Laia conoce el enlace y llama con el id de esa sala y su propia clave.
  await jordi.accept(LAIA, 'social');
  await laia.send(JORDI, 'social', {
    kind: 'call',
    callId: room,
    action: 'invite',
    video: false,
    key: Buffer.alloc(32, 7).toString('base64'),
  });
  await jordi.sync();
  await tick();
  expect(J.call?.phase).toBe('ringing');
  await J.decline();
  await J.joinLink(room, 'social', ME);
  expect({ fase: J.call?.phase, clave: media.keys(room)[JORDI] }).toEqual({
    fase: 'waiting',
    clave: undefined,
  });
});
test('un admitido que cierra la app puede volver a ser admitido', async () => {
  const room = await roomWithJordi();
  await J.hangUp();
  const again = mk(jordi, JORDI);
  await again.joinLink(room, 'social', ME);
  await tick();
  expect(again.call?.phase).toBe('waiting');
  expect(M.call?.waiting).toEqual([JORDI]);
});
test('si admitir falla por la red, se puede volver a admitir', async () => {
  const room = await M.createLink('social');
  await M.joinLink(room, 'social', ME);
  await J.joinLink(room, 'social', ME);
  server.offline = true;
  await M.admit(JORDI).catch(() => undefined);
  server.offline = false;
  expect(M.call?.waiting).toEqual([JORDI]);
});
test('quien crea el enlace sigue siendo anfitrión tras cerrar la app', async () => {
  const room = await M.createLink('social');
  const again = mk(marta, ME);
  await again.joinLink(room, 'social', ME);
  expect(again.call?.phase).toBe('active');
});
test('quien espera no ve quién está dentro', async () => {
  const room = await M.createLink('social');
  await M.joinLink(room, 'social', ME);
  await L.joinLink(room, 'social', ME);
  await M.admit(LAIA);
  await laia.sync();
  await tick();
  await J.joinLink(room, 'social', ME);
  await tick();
  expect(J.call?.participants).toEqual([]);
});
test('llamadas cruzadas: una de las dos conecta', async () => {
  await Promise.all([M.start(LAIA, 'social', false), L.start(ME, 'social', false)]);
  await syncAll();
  await syncAll();
  expect([M.call?.phase, L.call?.phase]).toEqual(['active', 'active']);
  // Se ha hablado una vez: en Llamadas sale una.
  for (const r of [marta, laia]) expect(await r.callHistory('social')).toHaveLength(1);
});
test('entrante mientras se crea la sala propia: queda como perdida y a quien llama se le dice', async () => {
  let go!: () => void;
  const gate = new Promise<void>((r) => (go = r));
  const api = media.api(ME);
  const m = mk(marta, ME, media.engine, { ...api, create: () => gate.then(() => api.create()) });
  await marta.accept(JORDI, 'social');
  await jordi.accept(ME, 'social');
  await all.splice(0, 1)[0]!.dispose();
  const calling = m.start(JORDI, 'social', false);
  await L.start(ME, 'social', false);
  await marta.sync();
  await tick();
  go();
  await calling;
  await laia.sync();
  await tick();
  expect([m.call?.peerId, L.call]).toEqual([JORDI, null]);
  expect((await marta.calls()).find((c) => c.peerId === LAIA)).toMatchObject({ outcome: 'missed' });
});
test('desconexión tardía de la llamada anterior no corta la nueva', async () => {
  const opts: ConnectOptions[] = [];
  const m = mk(marta, ME, {
    ...media.engine,
    connect: (o) => {
      opts.push(o);
      return media.engine.connect(o);
    },
  });
  await m.start(LAIA, 'social', false);
  await m.hangUp();
  await m.start(LAIA, 'social', false);
  opts[0]!.onDisconnected();
  await tick();
  expect(m.call).not.toBeNull();
});
test('colgar corta el audio aunque la red no conteste', async () => {
  const s = slow();
  s.release();
  const m = mk(marta, ME, s.engine);
  await m.start(LAIA, 'social', false);
  const send = marta.send.bind(marta);
  let free!: () => void;
  marta.send = () => new Promise<void>((r) => (free = r));
  const p = m.hangUp();
  await tick(200);
  const left = s.log.left;
  free();
  await p;
  marta.send = send;
  expect(left).toBe(true);
});
test('rechazar sin red deja de sonar', async () => {
  await L.start(ME, 'social', false);
  await marta.sync();
  await tick();
  server.offline = true;
  await M.decline().catch(() => undefined);
  expect(M.call).toBeNull();
});
test('colgar un grupo que aún suena deja de sonar a los demás', async () => {
  await ringingGroup();
  expect(L.call?.phase).toBe('ringing');
  await M.hangUp();
  await laia.sync();
  await tick();
  expect(L.call).toBeNull();
});
test('todos rechazan en un grupo: quien llama deja de llamar', async () => {
  const g = await marta.createGroup('social', 'Piso', [LAIA]);
  await laia.sync();
  await M.start(g, 'social', false);
  await laia.sync();
  await tick();
  await L.decline();
  await marta.sync();
  await tick();
  expect(M.call).toBeNull();
});
test('el fin mandado por un miembro cualquiera no corta el timbre de otro', async () => {
  await ringingGroup();
  const callId = M.call!.id;
  await jordi.send(LAIA, 'social', { kind: 'call', callId, action: 'end', video: false });
  await laia.sync();
  await tick();
  expect(L.call?.phase).toBe('ringing');
});
test('volver a llamar en el registro de una llamada de grupo/oculta: chats ocultos no salen en Llamadas', async () => {
  await L.start(ME, 'social', false);
  await marta.sync();
  await tick();
  await M.decline();
  await marta.setSecretCode('1234');
  await marta.setHidden(LAIA, 'social', true);
  await renderRouter(routes(), { initialUrl: '/mensajes/llamadas' });
  await tick(300);
  expect(screen.queryByText('Laia Giró')).toBeNull();
});
test('salir de la pantalla de llamada: hay forma de volver', async () => {
  await renderRouter(routes(), { initialUrl: '/mensajes' });
  await act(() => M.start(LAIA, 'social', false));
  await tick(300);
  expect(M.call).not.toBeNull();
  expect(
    screen.queryByRole('button', { name: /llamada en curso|volver a la llamada|colgar/i }),
  ).not.toBeNull();
});
test('un fallo al activar la cámara se dice', async () => {
  const m = mk(marta, ME, {
    ...media.engine,
    connect: async (o) => ({
      ...(await media.engine.connect(o)),
      setCamera: async () => {
        throw new Error('permiso denegado');
      },
    }),
  });
  useMessaging.setState({ calls: m });
  await m.start(LAIA, 'social', false);
  await renderRouter(routes(), { initialUrl: '/llamada/actual' });
  await fireEvent.press(await screen.findByRole('button', { name: 'Activar vídeo' }));
  await act(() => tick(200));
  expect(screen.queryByText(/no se ha podido|permiso|algo ha ido mal/i)).not.toBeNull();
});
test('mientras conecta mi llamada se ve la pantalla y se puede colgar', async () => {
  const s = slow();
  const m = mk(marta, ME, s.engine);
  useMessaging.setState({ calls: m });
  await renderRouter(routes(), { initialUrl: `/mensajes/${LAIA}?modo=social` });
  await fireEvent.press(await screen.findByRole('button', { name: 'Llamada de voz' }));
  await act(() => s.connecting);
  await act(() => tick(200));
  const found = screen.queryByRole('button', { name: 'Colgar' });
  s.release();
  await act(() => tick(100));
  expect(found).not.toBeNull();
});
test('la invitación de un modo no se contesta por otro', async () => {
  const seen: string[] = [];
  const send = marta.send.bind(marta);
  await marta.accept(JORDI, 'social');
  await jordi.accept(ME, 'social');
  await M.start(JORDI, 'dating', false);
  marta.send = async (p, mode, b) => {
    seen.push(`${mode}:${(b as { action?: string }).action}`);
    if (mode === 'dating' && p === LAIA) throw new Error('El modo no permite este chat');
    return send(p, mode, b);
  };
  await L.start(ME, 'social', false);
  await marta.sync();
  await tick();
  expect({
    avisos: seen,
    perdida: (await marta.calls()).some((c) => c.peerId === LAIA && c.outcome === 'missed'),
  }).toEqual({ avisos: ['social:busy'], perdida: true });
});
test('quien contesta tarde (quien llamaba ya no está) no se queda solo', async () => {
  await L.start(ME, 'social', false);
  await marta.sync();
  await tick();
  server.offline = true;
  await L.hangUp();
  server.offline = false; // el aviso de colgar se pierde
  jest.useFakeTimers();
  try {
    await M.accept();
    await jest.advanceTimersByTimeAsync(5 * RING_WINDOW_MS);
  } finally {
    jest.useRealTimers();
  }
  expect(M.call).toBeNull();
});
test('devolver la llamada a quien te llamó siendo desconocido suena', async () => {
  await M.start(JORDI, 'social', false);
  await jordi.sync();
  await tick();
  await M.hangUp();
  await syncAll();
  await J.start(ME, 'social', false);
  await marta.sync();
  await tick();
  expect(M.call?.phase).toBe('ringing');
});
test('una invitación con un id repetido no reescribe el registro', async () => {
  await L.start(ME, 'social', false);
  await marta.sync();
  await tick();
  const callId = M.call!.id;
  await M.accept();
  await M.hangUp();
  await syncAll();
  await laia.send(ME, 'social', {
    kind: 'call',
    callId,
    action: 'invite',
    video: false,
    key: Buffer.alloc(32, 7).toString('base64'),
  });
  await marta.sync();
  await tick();
  await M.hangUp();
  expect(await marta.calls()).toMatchObject([{ outcome: 'answered' }]);
});
test('colgar la persona llamada (otro dispositivo): declinar en uno no corta lo contestado', async () => {
  await M.start(LAIA, 'social', false);
  await laia.sync();
  await tick();
  await L.accept();
  const callId = M.call!.id;
  await laia.send(ME, 'social', { kind: 'call', callId, action: 'decline', video: false });
  await marta.sync();
  await tick();
  expect(M.call?.phase).toBe('active');
});
test('llamadas de Citas no salen en la lista de otro modo', async () => {
  await marta.saveCall({
    id: '01900000-0000-7000-8000-0000000000aa',
    peerId: JORDI,
    mode: 'dating',
    video: true,
    direction: 'incoming',
    outcome: 'answered',
    startedAt: new Date().toISOString(),
  });
  await renderRouter(routes(), { initialUrl: '/mensajes/llamadas?modo=social' });
  await act(() => tick(300));
  expect(screen.queryByText('Jordi Puig')).toBeNull();
});

test('en una llamada de Citas, la de un contacto normal queda como perdida', async () => {
  const me = await server.runtime(ME, PROFILES, {
    rules: { dating: { allows: async (id) => id === JORDI } },
  });
  await me.accept(LAIA, 'social');
  await jordi.accept(ME, 'social');
  const m = mk(me, ME);
  await m.start(JORDI, 'dating', false);
  await L.start(ME, 'social', false);
  await me.sync();
  await tick();
  await laia.sync();
  await tick();
  expect({
    registro: (await me.calls()).filter((c) => c.peerId === LAIA).map((c) => c.outcome),
    ella: L.call?.phase ?? 'fin',
  }).toEqual({ registro: ['missed'], ella: 'fin' });
});
test('un desconocido en modo Citas suena si no se puede comprobar el match', async () => {
  const me = await server.runtime(ME, PROFILES, {
    rules: {
      dating: {
        allows: async () => {
          throw new Error('sin red');
        },
      },
    },
  });
  const m = mk(me, ME);
  await J.start(ME, 'dating', true);
  await me.sync();
  await tick();
  expect(m.call).toBeNull();
});
test('el enlace no enciende la cámara antes de que la persona lo confirme', async () => {
  const room = await L.createLink('social');
  const s = slow();
  s.release();
  useMessaging.setState({ calls: mk(marta, ME, s.engine) });
  await renderRouter(routes(), { initialUrl: `/llamada/${room}?de=${LAIA}` });
  await act(() => tick(300));
  expect(s.log).toMatchObject({ mic: null, cam: null });
});
test('cuando rechazan, quien llama lee por qué ha terminado', async () => {
  await renderRouter(routes(), { initialUrl: `/mensajes/${LAIA}?modo=social` });
  await fireEvent.press(await screen.findByRole('button', { name: 'Llamada de voz' }));
  await waitFor(() => expect(screen).toHavePathname('/llamada/actual'));
  await act(async () => {
    await laia.sync();
    await tick();
    await L.decline();
    await marta.sync();
    await tick(200);
  });
  expect(M.call).toBeNull();
  expect(screen.queryByText(/rechaz|ocupad|no contesta/i)).not.toBeNull();
});
test('si termina con otra pantalla encima, la de llamada no queda en blanco', async () => {
  const { router } = require('expo-router');
  await renderRouter(routes(), { initialUrl: '/mensajes' });
  await act(() => M.start(LAIA, 'social', false));
  await act(async () => {
    router.push('/llamada/actual');
    await tick(200);
  });
  await act(async () => {
    router.push('/mensajes/llamadas');
    await tick(200);
  });
  await act(async () => {
    await M.hangUp();
    await tick(200);
  });
  expect(screen).toHavePathname('/mensajes/llamadas');
});
test('enlace caducado: la pantalla ofrece salir', async () => {
  await renderRouter(routes(), {
    initialUrl: '/llamada/01900000-0000-7000-8000-0000000000ff?de=' + LAIA,
  });
  await act(() => tick(300));
  await fireEvent.press(screen.getByRole('button', { name: 'Unirse' }));
  await act(() => tick(100));
  expect(
    screen.getByText('No se ha podido entrar. Puede que el enlace ya no sirva: pide uno nuevo.'),
  ).toBeTruthy();
  expect(screen.queryAllByRole('button').length).toBeGreaterThan(0);
});
test('llamada 1:1 normal se contesta y quien recibe cuelga', async () => {
  await M.start(LAIA, 'social', false);
  await laia.sync();
  await tick();
  await L.accept();
  await tick();
  await L.hangUp();
  await marta.sync();
  await tick();
  expect([M.call, L.call]).toEqual([null, null]);
});
test('un enlace propio se puede volver a encontrar en Llamadas', async () => {
  const room = await M.createLink('social');
  await renderRouter(routes(), { initialUrl: '/mensajes/llamadas' });
  await act(() => tick(300));
  expect(screen.queryByText('Sin llamadas')).toBeNull();
  expect(room).toBeTruthy();
});

// Carreras entre llamar, contestar, colgar y perder la red (auditoría, ronda 2).

/** Motor que apunta micro y cámara reales y las opciones recibidas. */
function spy(gateAfterWants?: Promise<void>) {
  const log = {
    mic: false,
    cam: false,
    opts: [] as Parameters<CallEngine['connect']>[0][],
    read: () => undefined as void,
  };
  const engine: CallEngine = {
    ...media.engine,
    connect: async (o) => {
      log.opts.push(o);
      const inner = await media.engine.connect(o);
      const w = o.wants();
      log.mic = w.microphone;
      log.cam = w.camera;
      log.read();
      await gateAfterWants;
      const s: CallSession = {
        ...inner,
        setMicrophone: async (on) => void (log.mic = on),
        setCamera: async (on) => void (log.cam = on),
        leave: async () => {
          log.mic = false;
          log.cam = false;
          await inner.leave();
        },
      };
      return s;
    },
  };
  return { engine, log };
}
/** Marta y Laia hablando. */
const talk = async () => {
  await M.start(LAIA, 'social', false);
  await laia.sync();
  await tick();
  await L.accept();
  await tick();
};

test('quien vuelve por el enlace y no es admitido no tiene la clave', async () => {
  const room = await roomWithJordi();
  await J.hangUp();
  await J.joinLink(room, 'social', ME);
  await tick();
  const waiting = {
    fase: J.call?.phase,
    espera: M.call?.waiting,
    tieneClave: !!media.keys(room)[JORDI],
    igual: media.keys(room)[JORDI] === media.keys(room)[ME],
  };
  await M.turnAway(JORDI);
  await jordi.sync();
  await tick();
  expect({ ...waiting }).toEqual({
    fase: 'waiting',
    espera: [JORDI],
    tieneClave: false,
    igual: false,
  });
});
test('anfitrión que cierra la app y vuelve: volver a admitir devuelve la misma clave a los dos', async () => {
  const room = await roomWithJordi();
  const again = mk(marta, ME);
  await again.joinLink(room, 'social', ME);
  await tick();
  expect(again.call?.waiting).toEqual([JORDI]);
  await again.admit(JORDI);
  await jordi.sync();
  await tick();
  const k = media.keys(room);
  expect(k[JORDI] === k[ME]).toBe(true);
});
test('llamadas cruzadas voz/vídeo: no enciende la cámara de quien llamó por voz ni abre el micro silenciado', async () => {
  // Laia (vídeo) tiene el id menor: gana su sala.
  await all.shift()!.dispose();
  const s = spy();
  const m = mk(marta, ME, s.engine);
  await L.start(ME, 'social', true);
  await tick(5);
  await m.start(LAIA, 'social', false);
  await m.toggleMute();
  await marta.sync();
  await tick(80);
  expect({ fase: m.call?.phase, cam: s.log.cam, mic: s.log.mic, muted: m.call?.muted }).toEqual({
    fase: 'active',
    cam: false,
    mic: false,
    muted: true,
  });
});
test('encender y apagar la cámara mientras conecta la deja apagada', async () => {
  let go!: () => void;
  const s = spy(new Promise<void>((r) => (go = r)));
  let read!: () => void;
  const opened = new Promise<void>((r) => (read = r));
  s.log.read = () => read();
  // aún sin conectar, la persona enciende la cámara
  const api = media.api(ME);
  let joined!: () => void;
  const gate = new Promise<void>((r) => (joined = r));
  const m = mk(marta, ME, s.engine, { ...api, join: (id) => gate.then(() => api.join(id)) });
  const p = m.start(LAIA, 'social', false);
  await tick();
  await m.toggleCamera();
  joined();
  await opened; // la cámara se está abriendo
  await m.toggleCamera();
  go();
  await p;
  expect({ pantalla: m.call?.cameraOn, real: s.log.cam }).toEqual({ pantalla: false, real: false });
});
test('quien llama cuelga sin red y vuelve a llamar mientras aún suena: suena la nueva', async () => {
  await L.start(ME, 'social', false);
  await marta.sync();
  await tick();
  const old = M.call?.id;
  server.offline = true;
  await L.hangUp();
  server.offline = false;
  await L.start(ME, 'social', false);
  await marta.sync();
  await tick();
  await M.accept();
  await tick();
  expect({
    nueva: M.call?.id !== old,
    juntas: M.call?.id === L.call?.id,
    ella: L.call?.phase,
  }).toEqual({ nueva: true, juntas: true, ella: 'active' });
});
test('se le cierra la app en plena llamada y vuelve a llamar enseguida', async () => {
  await L.start(ME, 'social', false);
  await marta.sync();
  await tick();
  await M.accept();
  await tick();
  const crashed = L.call!.id;
  // La app de Laia muere: LiveKit aún la da por presente unos segundos.
  const L2 = mk(laia, LAIA);
  await tick(5200);
  await L2.start(ME, 'social', false);
  await marta.sync();
  await tick();
  const perdida = (await marta.calls()).some((c) => c.id === L2.call?.id);
  expect({ suena: M.call?.phase === 'ringing' && M.call.id !== crashed, rastro: perdida }).toEqual({
    suena: true,
    rastro: true,
  });
});
test('grupo: quien llama cuelga justo cuando contestas: no te quedas solo con el micro abierto', async () => {
  const g = await marta.createGroup('social', 'Piso', [LAIA, JORDI]);
  await laia.sync();
  await jordi.sync();
  await laia.accept(g, 'social');
  await M.start(g, 'social', false);
  let go!: () => void;
  const gate = new Promise<void>((r) => (go = r));
  await all.splice(1, 1)[0]!.dispose();
  const api = media.api(LAIA);
  const l = mk(laia, LAIA, media.engine, { ...api, join: (id) => gate.then(() => api.join(id)) });
  await laia.sync();
  await tick();
  const p = l.accept();
  await M.hangUp();
  await laia.sync();
  await tick();
  go();
  await p;
  await tick();
  expect(l.call?.phase ?? null).toBeNull();
});
test('dos miembros llaman al grupo a la vez: acaban en la misma sala', async () => {
  const g = await marta.createGroup('social', 'Piso', [LAIA, JORDI]);
  await laia.sync();
  await jordi.sync();
  await laia.accept(g, 'social');
  await jordi.accept(g, 'social');
  await Promise.all([M.start(g, 'social', false), L.start(g, 'social', false)]);
  await syncAll();
  await syncAll();
  expect({ misma: M.call?.id === L.call?.id, m: M.call?.phase, l: L.call?.phase }).toEqual({
    misma: true,
    m: 'active',
    l: 'active',
  });
});
test('silenciar que termina tarde no marca como silenciada la llamada siguiente', async () => {
  let free!: () => void;
  const m = mk(marta, ME, {
    ...media.engine,
    connect: async (o) => {
      const inner = await media.engine.connect(o);
      let n = 0;
      return {
        ...inner,
        setMicrophone: () => (n++ === 0 ? Promise.resolve() : new Promise<void>((r) => (free = r))),
      };
    },
  });
  await m.start(LAIA, 'social', false);
  const t = m.toggleMute();
  await m.hangUp();
  await m.start(LAIA, 'social', false);
  free();
  await t;
  expect(m.call?.muted).toBe(false);
});
test('la entrante de un chat oculto no enseña el nombre', async () => {
  await marta.setSecretCode('1234');
  await marta.setHidden(LAIA, 'social', true);
  marta.hideAgain();
  await renderRouter(routes(), { initialUrl: '/mensajes' });
  await L.start(ME, 'social', false);
  await act(async () => {
    await marta.sync();
    await tick(300);
  });
  expect(screen).toHavePathname('/llamada/entrante');
  expect(screen.queryByText('Laia Giró')).toBeNull();
});
test('a quien contesta y no puede conectar: quien llamaba lee por qué termina', async () => {
  const bad = mk(marta, ME, { ...media.engine, connect: () => Promise.reject(new Error('x')) });
  await L.start(ME, 'social', false);
  await marta.sync();
  await tick();
  await bad.accept().catch(() => undefined);
  await laia.sync();
  await tick();
  expect({ fin: L.call, motivo: L.store.getState().ending }).toEqual({
    fin: null,
    motivo: expect.any(String),
  });
});
test('un «ocupado» que tarda no retiene el «colgar» de la llamada en curso', async () => {
  await marta.accept(JORDI, 'social');
  await L.start(ME, 'social', false);
  await marta.sync();
  await tick();
  await M.accept();
  await tick();
  const send = marta.send.bind(marta);
  let free!: () => void;
  marta.send = (p, mo, b) =>
    b.kind === 'call' && b.action === 'busy'
      ? new Promise<void>((r) => (free = r))
      : send(p, mo, b);
  await J.start(ME, 'social', false);
  await marta.sync();
  await tick();
  await L.hangUp();
  await marta.sync();
  await tick(100);
  const call = M.call;
  free();
  expect(call).toBeNull();
});
test('si te admiten mientras se abre el micrófono, la clave se aplica', async () => {
  let go!: () => void;
  const s = spy(new Promise<void>((r) => (go = r)));
  const j = mk(jordi, JORDI, s.engine);
  const room = await M.createLink('social');
  await M.joinLink(room, 'social', ME);
  const p = j.joinLink(room, 'social', ME);
  await tick();
  expect(M.call?.waiting).toEqual([JORDI]);
  await M.admit(JORDI);
  await jordi.sync();
  await tick();
  go();
  await p;
  await tick();
  const k = media.keys(room);
  expect({ fase: j.call?.phase, misma: k[JORDI] === k[ME] }).toEqual({
    fase: 'active',
    misma: true,
  });
});
test('quien salió de un enlace no conserva la clave que usan los demás', async () => {
  const room = await roomWithJordi();
  await L.joinLink(room, 'social', ME);
  await tick();
  await M.admit(LAIA);
  await laia.sync();
  await tick();
  const old = media.keys(room)[JORDI];
  await J.hangUp();
  await tick();
  await laia.sync();
  await tick();
  const k = media.keys(room);
  expect({ cambia: k[ME] !== old, laia: k[LAIA] === k[ME] }).toEqual({ cambia: true, laia: true });
});

test('bloquear a la otra persona en plena llamada la termina en los dos móviles', async () => {
  await talk();
  await M.dropWith(LAIA);
  expect(M.call).toBeNull();
  await laia.sync();
  await tick();
  expect(L.call).toBeNull();
});

test('a quien sacan del grupo le sacan de la llamada y los demás cambian la clave', async () => {
  const g = await marta.createGroup('social', 'Piso', [LAIA, JORDI]);
  for (const r of [laia, jordi]) {
    await r.sync();
    await r.accept(g, 'social');
  }
  await M.start(g, 'social', false);
  const room = M.call!.id;
  for (const [r, c] of [
    [laia, L],
    [jordi, J],
  ] as const) {
    await r.sync();
    await tick();
    await c.accept();
  }
  await tick();
  const before = media.keys(room)[ME];
  await marta.updateGroup(g, (group) => ({
    ...group,
    members: group.members.filter((m) => m.accountId !== JORDI),
  }));
  await tick();
  await syncAll();
  const keys = media.keys(room);
  expect(J.call).toBeNull();
  expect(keys[JORDI]).toBeUndefined();
  expect(keys[ME]).not.toBe(before);
  expect(keys[LAIA]).toBe(keys[ME]);
});

test('sin permiso de cámara se contesta solo con voz', async () => {
  await L.start(ME, 'social', true);
  await marta.sync();
  await tick();
  await M.accept({ camera: false });
  expect(M.call).toMatchObject({ phase: 'active', cameraOn: false, video: true });
});

test('mientras se rehace la conexión se dice, y en Llamadas un enlace viejo sale caducado', async () => {
  const { engine, log } = spy();
  const m = mk(marta, ME, engine);
  await m.start(LAIA, 'social', false);
  log.opts[0]!.onReconnecting(true);
  expect(m.call?.reconnecting).toBe(true);
  log.opts[0]!.onReconnecting(false);
  expect(m.call?.reconnecting).toBe(false);
  const id = '01900000-0000-7000-8000-0000000000bb';
  const startedAt = new Date(Date.now() - 3 * 86_400_000).toISOString();
  await marta.saveCall({
    id,
    peerId: id,
    mode: 'social',
    video: true,
    direction: 'outgoing',
    outcome: 'link',
    startedAt,
  });
  await renderRouter(routes(), { initialUrl: '/mensajes/llamadas?modo=social' });
  expect(await screen.findByText(/Caducado/)).toBeTruthy();
});

/** Los tres se han aceptado en un grupo y Laia ha contestado a la llamada de Marta. */
const groupTalk = async () => {
  const group = await marta.createGroup('social', 'Piso', [LAIA, JORDI]);
  for (const r of [laia, jordi]) {
    await r.sync();
    await r.accept(group, 'social');
  }
  await M.start(group, 'social', false);
  await syncAll();
  await L.accept();
  await tick();
  return group;
};
test('quien crea un enlace y vuelve no es oído por quien aún pide paso (R6A-02)', async () => {
  const room = await roomWithJordi();
  const old = media.keys(room)[JORDI];
  await M.hangUp();
  await M.joinLink(room, 'social', ME);
  await tick();
  expect(M.call).toMatchObject({ waiting: [JORDI], participants: [] });
  expect(media.keys(room)[ME]).not.toBe(old);
  await M.admit(JORDI);
  await syncAll();
  expect(media.keys(room)[JORDI]).toBe(media.keys(room)[ME]);
});

test('si la llamada del grupo ha acabado, a los demás les deja de sonar (R6A-04)', async () => {
  await groupTalk();
  expect(J.call?.phase).toBe('ringing');
  await L.hangUp();
  await tick();
  await M.hangUp();
  await syncAll();
  expect(J.call).toBeNull();
});

test('a quien se le corta la llamada del grupo, al volver a llamar entra en la misma (R6A-05)', async () => {
  const group = await groupTalk();
  const room = M.call!.id;
  await J.accept();
  await tick();
  await L.hangUp();
  await tick();
  await L.start(group, 'social', false);
  await syncAll();
  await syncAll();
  expect(L.call).toMatchObject({ id: room, phase: 'active' });
  expect(M.call).toMatchObject({ id: room, participants: expect.arrayContaining([LAIA, JORDI]) });
  expect(new Set(Object.values(media.keys(room))).size).toBe(1);
  expect((await marta.callHistory('social')).map((c) => c.outcome)).toEqual(['answered']);
});

test('si la clave nueva no llega por un corte, se insiste (R6A-06)', async () => {
  const room = await roomWithJordi();
  await jordi.accept(ME, 'social');
  await L.joinLink(room, 'social', ME);
  await tick();
  await M.admit(LAIA);
  await syncAll();
  const share = jest.spyOn(marta, 'shareCallKey').mockResolvedValueOnce([LAIA]);
  await J.hangUp();
  await tick();
  expect(media.keys(room)[LAIA]).not.toBe(media.keys(room)[ME]);
  await waitFor(() => expect(share).toHaveBeenCalledTimes(2), { timeout: 3000 });
  await syncAll();
  expect(media.keys(room)[LAIA]).toBe(media.keys(room)[ME]);
});

test('si no se le puede decir que no, sigue esperando (R6A-06)', async () => {
  const room = await M.createLink('social');
  await M.joinLink(room, 'social', ME);
  await J.joinLink(room, 'social', ME);
  jest.spyOn(marta, 'send').mockRejectedValueOnce(new Error('sin red'));
  await expect(M.turnAway(JORDI)).rejects.toThrow('sin red');
  expect(M.call?.waiting).toEqual([JORDI]);
  await M.turnAway(JORDI);
  await syncAll();
  expect(J.store.getState()).toMatchObject({ call: null, ending: 'turnedAway' });
});

test('con los mensajes cerrados también se puede entrar por un enlace (R6A-07)', async () => {
  const closed = await server.runtime(JORDI, PROFILES, {
    rules: { social: { open: async () => false } },
  });
  const guest = mk(closed, JORDI);
  const room = await M.createLink('social');
  await M.joinLink(room, 'social', ME);
  await guest.joinLink(room, 'social', ME);
  await M.admit(JORDI);
  await closed.sync();
  await tick();
  expect(guest.call?.phase).toBe('active');
  expect(media.keys(room)[JORDI]).toBe(media.keys(room)[ME]);
});

test('un enlace propio lo es en cualquier móvil de la cuenta (R6A-08)', async () => {
  const room = await M.createLink('social');
  const tablet = mk(await server.runtime(ME, PROFILES), ME);
  await tablet.joinLink(room, 'social', ME);
  await J.joinLink(room, 'social', ME);
  expect(tablet.call).toMatchObject({ phase: 'active', waiting: [JORDI] });
});

test('la llamada se cierra diciendo por qué si ya no se es del grupo (R6A-13)', async () => {
  const group = await groupTalk();
  await laia.leaveGroup(group);
  await tick(100);
  expect(L.store.getState()).toMatchObject({ call: null, ending: 'removed' });
  await M.hangUp();
  await marta.leaveGroup(group);
  await renderRouter(routes(), { initialUrl: '/mensajes/llamadas?modo=social' });
  expect(await screen.findByText('Piso')).toBeTruthy();
  await waitFor(() => expect(screen.queryByRole('button', { name: /Volver a llamar/ })).toBeNull());
});

test('se dice cuando la otra persona se queda sin conexión (R6A-11)', async () => {
  await talk();
  await renderRouter(routes(), { initialUrl: '/llamada/actual' });
  expect(screen.queryByText(/sin conexión/)).toBeNull();
  const lost = (L as unknown as { session: CallSession }).session;
  await act(() => lost.leave());
  expect(await screen.findByText('Laia Giró se ha quedado sin conexión. Esperando…')).toBeTruthy();
});

test('en plena llamada no se graba una nota de voz (R6A-01)', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await talk();
  await renderRouter(routes(), { initialUrl: `/mensajes/${LAIA}?modo=social` });
  await fireEvent.press(await screen.findByRole('button', { name: /grabar/i }));
  expect(alert).toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Enviar nota de voz' })).toBeNull();
  alert.mockRestore();
});

test('a quien se ha quedado solo en la llamada del grupo le llega la siguiente (R9A-03)', async () => {
  const group = await groupTalk();
  await J.hangUp();
  await M.hangUp();
  await syncAll();
  expect(L.call?.phase).toBe('active');
  await M.start(group, 'social', false);
  await syncAll();
  await syncAll();
  expect([M.call?.phase, L.call?.phase]).toEqual(['active', 'active']);
  expect(M.call!.id).toBe(L.call!.id);
});

test('devolver la llamada mientras el otro aún llama conecta (R9A-04)', async () => {
  await jordi.accept(ME, 'social');
  await J.start(ME, 'social', false);
  await marta.sync();
  await tick();
  expect(M.call).toBeNull();
  await marta.accept(JORDI, 'social');
  const real = Date.now;
  const later = jest.spyOn(Date, 'now').mockImplementation(() => real() + 8_000);
  await M.start(JORDI, 'social', false);
  await syncAll();
  await syncAll();
  later.mockRestore();
  expect([M.call?.phase, J.call?.phase]).toEqual(['active', 'active']);
  expect(M.call!.id).toBe(J.call!.id);
});
