import { once } from 'node:events';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Messaging } from '@lumen/messaging';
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
  hub.attach(http, verifier, messaging, []);
  http.listen(0, '127.0.0.1');
  await once(http, 'listening');
  url = `ws://127.0.0.1:${(http.address() as AddressInfo).port}${STREAM_PATH}`;
});
afterEach(async () => {
  hub.close();
  http.close();
  await once(http, 'close');
});

describe('Canal de avisos', () => {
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
});
