import { generateKeyPairSync, verify } from 'node:crypto';
import { createServer, type Http2Server, type IncomingHttpHeaders } from 'node:http2';
import type { AddressInfo } from 'node:net';
import { ApnsSender } from './apns';

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const config = {
  key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  keyId: 'LLAVE12345',
  teamId: 'EQUIPO1234',
  topic: 'app.lumen.dev',
  sandbox: false,
};
const push = { title: 'LUMEN', body: 'Tienes avisos nuevos', href: '/notificaciones', group: 'g' };
const token = 'ab'.repeat(32);

describe('avisos a iPhone con Apple (NUC-16)', () => {
  let server: Http2Server;
  let sender: ApnsSender;
  let answer: { status: number; reason?: string };
  const received: { headers: IncomingHttpHeaders; body: unknown }[] = [];

  beforeAll(async () => {
    server = createServer();
    server.on('stream', (stream, headers) => {
      let body = '';
      stream.on('data', (chunk) => (body += chunk));
      stream.on('end', () => {
        received.push({ headers, body: JSON.parse(body) });
        stream.respond({ ':status': answer.status });
        stream.end(answer.reason ? JSON.stringify({ reason: answer.reason }) : '');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    sender = new ApnsSender(config, `http://127.0.0.1:${(server.address() as AddressInfo).port}`);
  });
  afterAll(() => new Promise((resolve) => server.close(resolve)));

  test('manda el texto genérico, a dónde lleva y una llave que Apple puede comprobar', async () => {
    answer = { status: 200 };
    expect(await sender.send({ token }, push)).toBe('sent');
    const { headers, body } = received[0]!;
    expect(headers).toMatchObject({
      ':method': 'POST',
      ':path': `/3/device/${token}`,
      'apns-topic': 'app.lumen.dev',
      'apns-push-type': 'alert',
      'apns-collapse-id': 'g',
    });
    expect(body).toMatchObject({
      aps: { alert: { title: 'LUMEN', body: 'Tienes avisos nuevos' } },
      body: { href: '/notificaciones' },
    });
    const [head, claims, signature] = String(headers.authorization).slice(7).split('.');
    const read = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString());
    expect(read(head!)).toEqual({ alg: 'ES256', kid: 'LLAVE12345' });
    expect(read(claims!)).toEqual({ iss: 'EQUIPO1234', iat: expect.any(Number) });
    const signed = Buffer.from(`${head}.${claims}`);
    const key = { key: publicKey, dsaEncoding: 'ieee-p1363' as const };
    expect(verify('sha256', signed, key, Buffer.from(signature!, 'base64url'))).toBe(true);
  });

  test('lo que solo puede abrir el móvil va aparte y cada mensaje es un aviso (D-298)', async () => {
    answer = { status: 200 };
    await sender.send({ token }, { ...push, sealed: 'c29icmU=', silent: true });
    const { headers, body } = received.at(-1)!;
    expect(headers).not.toHaveProperty('apns-collapse-id');
    expect(body).toEqual({
      aps: { alert: { title: 'LUMEN', body: push.body }, 'thread-id': 'g', 'mutable-content': 1 },
      body: { href: '/notificaciones' },
      sealed: 'c29icmU=',
    });
  });

  test('un mensaje que no cabe en un aviso de Apple avisa sin decir de quién es', async () => {
    answer = { status: 200 };
    await sender.send({ token }, { ...push, sealed: 'x'.repeat(4096) });
    const { headers, body } = received.at(-1)!;
    expect(headers).toMatchObject({ 'apns-collapse-id': 'g' });
    expect(body).not.toHaveProperty('sealed');
  });

  test.each([
    { status: 410, reason: 'Unregistered' },
    { status: 400, reason: 'BadDeviceToken' },
  ])('un móvil que ya no tiene la app: $reason', async (reply) => {
    answer = reply;
    expect(await sender.send({ token }, push)).toBe('gone');
  });

  test('un fallo del servicio se dice, sin la dirección del móvil', async () => {
    answer = { status: 403, reason: 'InvalidProviderToken' };
    await expect(sender.send({ token }, push)).rejects.toThrow(
      'Apple ha rechazado el aviso: 403 InvalidProviderToken',
    );
  });

  test('si no se puede conectar, falla y no se queda esperando', async () => {
    await expect(
      new ApnsSender(config, 'http://127.0.0.1:1').send({ token }, push),
    ).rejects.toThrow();
  });
});
