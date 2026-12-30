import { generateKeyPairSync, verify } from 'node:crypto';
import { loadConfig } from '../config';
import { GoogleSender } from './google';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const account = {
  type: 'service_account',
  project_id: 'lumen-pruebas',
  client_email: 'avisos@lumen-pruebas.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
};
const env = (pasted: string) => ({
  NODE_ENV: 'test',
  IDENTITY_DATABASE_URL: 'postgres://nadie@localhost/nada',
  IDENTITY_MASTER_KEY: Buffer.alloc(32, 7).toString('base64'),
  FCM_SERVICE_ACCOUNT: pasted,
});
const push = { title: 'LUMEN', body: 'Tienes mensajes nuevos', href: '/mensajes', group: 'g' };
const token = `${'d'.repeat(22)}:APA91b${'x'.repeat(130)}`;

describe('avisos a Android con Google (NUC-16, D-301)', () => {
  const calls: { url: string; headers: Record<string, string>; body: string }[] = [];
  let answers: { status: number; body?: object }[];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string>, body: String(init.body) });
    const { status, body = {} } = answers.shift()!;
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  const pass = { status: 200, body: { access_token: 'pase', expires_in: 3600 } };
  const sender = () => new GoogleSender(loadConfig(env(JSON.stringify(account))).google!, fetcher);
  beforeEach(() => void (calls.length = 0));

  test('cambia su llave por un pase y manda el texto genérico y a dónde lleva', async () => {
    answers = [pass, { status: 200 }, { status: 200 }];
    const google = sender();
    expect(await google.send({ token }, push)).toBe('sent');
    const [asked, sent] = calls;
    const assertion = new URLSearchParams(asked!.body).get('assertion')!;
    const [head, claims, signature] = assertion.split('.');
    const read = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString());
    expect(read(head!)).toEqual({ alg: 'RS256', typ: 'JWT' });
    expect(read(claims!)).toMatchObject({
      iss: account.client_email,
      aud: 'https://oauth2.googleapis.com/token',
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
    });
    const signed = Buffer.from(`${head}.${claims}`);
    expect(verify('sha256', signed, publicKey, Buffer.from(signature!, 'base64url'))).toBe(true);
    expect(sent).toMatchObject({
      url: 'https://fcm.googleapis.com/v1/projects/lumen-pruebas/messages:send',
      headers: { authorization: 'Bearer pase' },
    });
    expect(JSON.parse(sent!.body)).toEqual({
      message: {
        token,
        notification: { title: 'LUMEN', body: 'Tienes mensajes nuevos' },
        data: { body: '{"href":"/mensajes"}' },
        android: {
          collapse_key: 'g',
          priority: 'HIGH',
          ttl: '86400s',
          notification: { channel_id: 'avisos', tag: 'g' },
        },
      },
    });
    // El pase vale una hora: el siguiente aviso no pide otro.
    await google.send({ token }, push);
    expect(calls).toHaveLength(3);
  });

  test('un móvil sin la app se olvida, y otro fallo se dice sin la dirección', async () => {
    answers = [pass, { status: 404 }, { status: 500 }];
    const google = sender();
    expect(await google.send({ token }, push)).toBe('gone');
    const failed = google.send({ token }, push);
    await expect(failed).rejects.toThrow('Aviso a Android rechazado: 500');
    await expect(failed).rejects.not.toThrow(token);
  });

  test('un pase que Google ya no admite se pide de nuevo', async () => {
    answers = [pass, { status: 401 }, pass, { status: 200 }];
    const google = sender();
    await expect(google.send({ token }, push)).rejects.toThrow('401');
    expect(await google.send({ token }, push)).toBe('sent');
    expect(calls.map(({ url }) => new URL(url).host)).toEqual([
      'oauth2.googleapis.com',
      'fcm.googleapis.com',
      'oauth2.googleapis.com',
      'fcm.googleapis.com',
    ]);
  });

  test('la cuenta de servicio vale pegada tal cual o en base64, y si no lo es no enseña nada de ella', () => {
    const encoded = Buffer.from(JSON.stringify(account)).toString('base64');
    expect(loadConfig(env(encoded)).google).toMatchObject({ projectId: 'lumen-pruebas' });
    expect(loadConfig(env('')).google).toBeUndefined();
    const broken = JSON.stringify({ ...account, project_id: undefined });
    expect(() => loadConfig(env(broken))).toThrow(/^FCM_SERVICE_ACCOUNT no es/);
  });
});
