import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { AwayMessage, Messaging } from '@lumen/messaging';
import { Logger } from '@nestjs/common';
import { WebSocket } from 'ws';
import type { AuthVerifier } from '../security/auth';
import { DeliveryHub, STREAM_PATH } from './delivery-hub';

const TOKEN = JSON.stringify({ type: 'auth', accessToken: 'x'.repeat(40) });
const verifier = {
  verify: async () => ({ accountId: 'a', sessionId: 's' }),
} as unknown as AuthVerifier;
const messaging = {
  devices: { requireOwn: async () => ({ accountId: 'a', deviceId: 1 }) },
} as unknown as Messaging;

let http: Server;
let hub: DeliveryHub;
let url: string;

beforeEach(async () => {
  http = createServer();
  hub = new DeliveryHub();
  hub.attach(http, verifier, messaging, [], 1);
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}${STREAM_PATH}`;
});
afterEach(async () => {
  hub.close();
  http.close();
  await once(http, 'close');
});

const connect = async (ip = '203.0.113.1') => {
  const socket = new WebSocket(url, { headers: { 'x-forwarded-for': `1.1.1.1, ${ip}` } });
  await once(socket, 'open');
  return socket;
};
const connectDevice = async () => {
  const socket = await connect();
  socket.send(TOKEN);
  await once(socket, 'message');
  return socket;
};

describe('Canal de avisos', () => {
  test('solo se avisa al móvil del que no está conectado, y si lo merece (NUC-16)', async () => {
    const envelope = { senderId: 'b', senderDeviceId: 1, type: 'message' as const, body: '' };
    const message = { sessionId: 's', envelope };
    const away: AwayMessage[] = [];
    hub.onAway = (told) => away.push(told);
    hub.notify('a', 1);
    hub.notify('a', 1, message);
    expect(away).toEqual([message]);
    const socket = await connectDevice();
    hub.notify('a', 1, message);
    await once(socket, 'message');
    expect(away).toEqual([message]);
  });

  test('el cuarto canal de un móvil cierra el más antiguo, y los avisos siguen llegando (SEG-98)', async () => {
    const first = await connectDevice();
    const closed = once(first, 'close');
    const others = [await connectDevice(), await connectDevice(), await connectDevice()];
    expect((await closed)[0]).toBe(4408);
    const notified = others.map((socket) => once(socket, 'message'));
    hub.notify('a', 1);
    for (const [data] of await Promise.all(notified))
      expect(JSON.parse(String(data))).toEqual({ type: 'envelopes' });
  });

  test('con cuarenta canales a la vez de un móvil quedan tres, aunque los viejos no contesten (ADV-07)', async () => {
    const sockets = [];
    for (let i = 0; i < 40; i++) sockets.push(await connect(`203.0.113.${i + 1}`));
    const ready = sockets.map((socket) => once(socket, 'message'));
    for (const socket of sockets) socket.send(TOKEN);
    await Promise.all(ready);
    const notified = jest.fn();
    for (const socket of sockets) socket.on('message', notified);
    hub.notify('a', 1);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(notified).toHaveBeenCalledTimes(3);
  });

  test('una red no puede acumular canales sin identificarse, y las demás siguen entrando (SEG-98)', async () => {
    const waiting = await Promise.all(Array.from({ length: 20 }, () => connect()));
    const [code] = await once(await connect(), 'close');
    expect(code).toBe(4429);
    await connect('203.0.113.2').then((other) => expect(other.readyState).toBe(WebSocket.OPEN));
    // Al irse uno, vuelve a haber sitio.
    waiting[0]!.close();
    await once(waiting[0]!, 'close');
    expect((await connectDevice()).readyState).toBe(WebSocket.OPEN);
  });

  test('un mensaje demasiado grande sin cuenta corta ese canal y no el servidor (SRV-01)', async () => {
    const attacker = new WebSocket(url);
    attacker.on('error', () => undefined);
    await once(attacker, 'open');
    attacker.send('x'.repeat(5_000));
    await once(attacker, 'close');

    const honest = new WebSocket(url);
    await once(honest, 'open');
    honest.send(TOKEN);
    const [reply] = await once(honest, 'message');
    expect(JSON.parse(String(reply))).toEqual({ type: 'ready' });
    honest.close();
  });

  test('si la base no contesta no se culpa a la sesión (VIG-11)', async () => {
    const down = Object.assign(new Error('connect'), { code: 'ECONNREFUSED' });
    const warned = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    const verify = jest.spyOn(verifier, 'verify').mockRejectedValueOnce(down);
    const socket = await connect();
    socket.send(TOKEN);
    expect((await once(socket, 'close'))[0]).toBe(1013);
    expect(warned).toHaveBeenCalledTimes(1);
    verify.mockRestore();
    warned.mockRestore();
  });

  test.each(['frozen', 'closed'])('una cuenta %s no abre canal', async (state) => {
    const verify = jest
      .spyOn(verifier, 'verify')
      .mockResolvedValueOnce({ accountId: 'a', sessionId: 's', [state]: true } as never);
    const socket = await connect();
    socket.send(TOKEN);
    const got = await Promise.race([
      once(socket, 'close').then(([c]) => c),
      once(socket, 'message').then(() => 'ready'),
    ]);
    expect(got).toBe(4401);
    verify.mockRestore();
  });
  test('un canal que se cierra mientras se comprueba no queda apuntado', async () => {
    let go!: () => void;
    const gate = new Promise<void>((r) => (go = r));
    const verify = jest.spyOn(verifier, 'verify').mockImplementationOnce(async () => {
      await gate;
      return { accountId: 'a', sessionId: 's' } as never;
    });
    const socket = await connect();
    socket.send(TOKEN);
    await new Promise((r) => setTimeout(r, 50));
    socket.terminate();
    await new Promise((r) => setTimeout(r, 50));
    go();
    await new Promise((r) => setTimeout(r, 50));
    expect((hub as unknown as { sockets: Map<string, unknown> }).sockets.size).toBe(0);
    verify.mockRestore();
  });
});
