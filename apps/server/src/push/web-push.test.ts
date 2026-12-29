import {
  createDecipheriv,
  createECDH,
  createPublicKey,
  hkdfSync,
  randomBytes,
  verify,
} from 'node:crypto';
import { WebPushSender } from './web-push';

const browser = createECDH('prime256v1');
const open = browser.generateKeys();
const auth = randomBytes(16);
const to = {
  token: 'https://web.push.apple.com/abc',
  webKeys: { p256dh: open.toString('base64url'), auth: auth.toString('base64url') },
};
const push = { title: 'LUMEN', body: 'Tienes avisos nuevos', href: '/notificaciones', group: 'g' };

/** Lo que hace el navegador al recibirlo (RFC 8188 y 8291). */
function read(body: Buffer): unknown {
  const salt = body.subarray(0, 16);
  const length = body[20]!;
  const sender = body.subarray(21, 21 + length);
  const secret = hkdfSync(
    'sha256',
    browser.computeSecret(sender),
    auth,
    Buffer.concat([Buffer.from('WebPush: info\0'), open, sender]),
    32,
  );
  const part = (info: string, bytes: number) =>
    Buffer.from(
      hkdfSync('sha256', Buffer.from(secret), salt, `Content-Encoding: ${info}\0`, bytes),
    );
  const decipher = createDecipheriv('aes-128-gcm', part('aes128gcm', 16), part('nonce', 12), {
    authTagLength: 16,
  });
  decipher.setAuthTag(body.subarray(-16));
  const text = Buffer.concat([decipher.update(body.subarray(21 + length, -16)), decipher.final()]);
  expect(text.at(-1)).toBe(2);
  return JSON.parse(text.subarray(0, -1).toString());
}

describe('avisos por la web (NUC-16, D-287)', () => {
  const fetcher = jest.fn<Promise<Response>, [string, RequestInit]>();
  const sender = new WebPushSender(
    Buffer.alloc(32, 7),
    'https://lumen.test',
    fetcher as unknown as typeof fetch,
  );
  const answer = (status: number) => fetcher.mockResolvedValueOnce(new Response(null, { status }));
  beforeEach(() => fetcher.mockReset());

  test('solo el navegador lee el aviso, y la llave dice quién lo manda', async () => {
    answer(201);
    expect(await sender.send(to, push)).toBe('sent');
    const [url, { headers, body }] = fetcher.mock.calls[0]!;
    expect(url).toBe(to.token);
    expect(Buffer.from(body as Uint8Array).toString('latin1')).not.toContain('avisos');
    expect(read(Buffer.from(body as Uint8Array))).toEqual(push);

    const sent = headers as Record<string, string>;
    expect(sent).toMatchObject({ 'content-encoding': 'aes128gcm', urgency: 'high', topic: 'g' });
    const [, pass, key] = /^vapid t=(\S+), k=(\S+)$/.exec(sent.authorization!)!;
    expect(key).toBe(sender.publicKey);
    const [head, claims, signature] = pass!.split('.');
    const now = Date.now() / 1000;
    const { exp, ...rest } = JSON.parse(Buffer.from(claims!, 'base64url').toString());
    expect(rest).toEqual({ aud: 'https://web.push.apple.com', sub: 'https://lumen.test' });
    expect(exp).toBeGreaterThan(now + 3600);
    expect(exp).toBeLessThan(now + 24 * 3600);
    const raw = Buffer.from(key!, 'base64url');
    const publicKey = createPublicKey({
      format: 'jwk',
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: raw.subarray(1, 33).toString('base64url'),
        y: raw.subarray(33).toString('base64url'),
      },
    });
    const signed = Buffer.from(`${head}.${claims}`);
    const how = { key: publicKey, dsaEncoding: 'ieee-p1363' as const };
    expect(verify('sha256', signed, how, Buffer.from(signature!, 'base64url'))).toBe(true);
  });

  test('la llave es la misma al reiniciar: si cambiase, nadie recibiría más avisos', () => {
    expect(new WebPushSender(Buffer.alloc(32, 7), 'https://lumen.test').publicKey).toBe(
      sender.publicKey,
    );
    expect(new WebPushSender(Buffer.alloc(32, 8), 'https://lumen.test').publicKey).not.toBe(
      sender.publicKey,
    );
  });

  test('una web que se ha quitado se olvida, y otro fallo se dice sin la dirección', async () => {
    answer(410);
    expect(await sender.send(to, push)).toBe('gone');
    answer(403);
    await expect(sender.send(to, push)).rejects.toThrow(/^Aviso por la web rechazado: 403$/);
  });
});
