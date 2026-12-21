import { LumenError, type ChatContent } from '@lumen/contracts';
import { NodeSignalEngine } from '@lumen/crypto/signal';
import { initCrypto, uuidv7 } from '@lumen/crypto';
import { Readable } from 'node:stream';
import { MemoryDeviceStore, MessagingClient, type MessagingApi } from '../client';
import { setupMessaging } from '../testing';

type Env = Awaited<ReturnType<typeof setupMessaging>>;

/** Un móvil de prueba: el cliente real con libsignal de Node, llamando directamente a los servicios. */
async function phone(env: Env, accountId = uuidv7()) {
  const caller = env.identity.openSession(accountId, uuidv7());
  const { devices, messages } = env.messaging;
  const api: MessagingApi = {
    register: async (req) => ({ deviceId: await devices.register(caller, req) }),
    uploadPreKeys: (req) => devices.uploadPreKeys(caller, req),
    preKeyCount: () => devices.preKeyCount(caller),
    bundles: (id) => devices.bundles(caller, id),
    send: async (req) => ({ serverTimestamp: (await messages.send(caller, req)).toISOString() }),
    inbox: () => messages.inbox(caller),
    ack: (ids) => messages.ack(caller, ids),
  };
  const store = new MemoryDeviceStore();
  const client = new MessagingClient(accountId, await NodeSignalEngine.create(), api, store);
  await client.start();
  return { accountId, caller, client, store, deviceId: client.deviceId! };
}
type Phone = Awaited<ReturnType<typeof phone>>;

const content = (text: string): ChatContent => ({
  v: 1,
  id: uuidv7(),
  sentAt: new Date().toISOString(),
  mode: 'social',
  kind: 'text',
  text,
});
const send = (from: Phone, to: Phone, text: string) =>
  from.client.send(to.accountId, content(text));
const receive = async (me: Phone) =>
  (await me.client.fetch()).messages.map((m) =>
    m.content.kind === 'text' ? m.content.text : m.content.kind,
  );

describe('Mensajería cifrada (MSG-01, SEC-17, SEC-18)', () => {
  let env: Env;
  beforeAll(() => initCrypto());
  beforeEach(async () => {
    env = await setupMessaging();
  });
  afterEach(() => env.close());

  test('dos móviles se escriben y el servidor solo guarda texto cifrado', async () => {
    const marta = await phone(env);
    const jordi = await phone(env);
    await send(marta, jordi, '¿Cenamos el viernes?');
    const pending = await env.messaging.messages.inbox(jordi.caller);
    expect(pending.envelopes).toHaveLength(1);
    expect(Buffer.from(pending.envelopes[0]!.body, 'base64').toString('latin1')).not.toContain(
      'Cenamos',
    );
    expect(env.notifier.calls).toEqual([`${jordi.accountId}.${jordi.deviceId}`]);

    expect(await receive(jordi)).toEqual(['¿Cenamos el viernes?']);
    expect((await env.messaging.messages.inbox(jordi.caller)).envelopes).toHaveLength(0);
    await send(jordi, marta, 'Sí, a las 21:00');
    expect(await receive(marta)).toEqual(['Sí, a las 21:00']);
  });

  test('cada paquete gasta una prekey de un solo uso', async () => {
    const marta = await phone(env);
    const jordi = await phone(env);
    expect(await env.messaging.devices.preKeyCount(jordi.caller)).toEqual({
      preKeys: 100,
      kyberPreKeys: 100,
    });
    const first = await env.messaging.devices.bundles(marta.caller, jordi.accountId);
    expect(first.devices[0]).toMatchObject({ preKey: { keyId: 1 }, kyberPreKey: { keyId: 2 } });
    expect(await env.messaging.devices.preKeyCount(jordi.caller)).toEqual({
      preKeys: 99,
      kyberPreKeys: 99,
    });
  });

  test('lo enviado llega también a nuestros otros dispositivos', async () => {
    const marta = await phone(env);
    const martaTablet = await phone(env, marta.accountId);
    const jordi = await phone(env);
    await send(marta, jordi, 'desde el móvil');
    const synced = await martaTablet.client.fetch();
    expect(synced.messages).toMatchObject([
      {
        senderId: marta.accountId,
        content: { text: 'desde el móvil', conversationWith: jordi.accountId },
      },
    ]);
  });

  test('con varios dispositivos hay que enviar un sobre a cada uno', async () => {
    const marta = await phone(env);
    const jordi = await phone(env);
    const jordiTablet = await phone(env, jordi.accountId);
    await send(marta, jordi, 'hola a los dos');
    expect(await receive(jordi)).toEqual(['hola a los dos']);
    expect(await receive(jordiTablet)).toEqual(['hola a los dos']);

    await expect(
      env.messaging.messages.send(marta.caller, {
        recipientId: jordi.accountId,
        envelopes: [{ deviceId: jordi.deviceId, registrationId: 1, type: 'whisper', body: 'AA==' }],
      }),
    ).rejects.toMatchObject({ code: 'DEVICES_CHANGED' });
  });

  test('al cerrar la sesión el dispositivo deja de recibir y se borra', async () => {
    const marta = await phone(env);
    const jordi = await phone(env);
    env.identity.closeSession(jordi.accountId, jordi.caller.sessionId);
    const { devices } = await env.messaging.devices.bundles(marta.caller, jordi.accountId);
    expect(devices).toEqual([]);
    await expect(env.messaging.messages.inbox(jordi.caller)).rejects.toBeInstanceOf(LumenError);
  });

  test('no se puede escribir con bloqueo ni a cuentas congeladas, y se responde igual', async () => {
    const marta = await phone(env);
    const jordi = await phone(env);
    env.identity.block(jordi.accountId, marta.accountId);
    await expect(
      env.messaging.devices.bundles(marta.caller, jordi.accountId),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    const laia = await phone(env);
    env.identity.frozen.add(laia.accountId);
    await expect(send(marta, laia, 'hola')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  test('confirmar solo borra los sobres propios', async () => {
    const marta = await phone(env);
    const jordi = await phone(env);
    await send(marta, jordi, 'para Jordi');
    const { envelopes } = await env.messaging.messages.inbox(jordi.caller);
    await env.messaging.messages.ack(
      marta.caller,
      envelopes.map((e) => e.id),
    );
    expect((await env.messaging.messages.inbox(jordi.caller)).envelopes).toHaveLength(1);
  });

  test('un sobre que nadie recoge se borra a los 30 días (SEC-32)', async () => {
    const marta = await phone(env);
    const jordi = await phone(env);
    await send(marta, jordi, 'nunca llega');
    env.clock.offsetMs = 29 * 24 * 3600_000;
    await env.messaging.messages.purgeUndelivered();
    expect((await env.messaging.messages.inbox(jordi.caller)).envelopes).toHaveLength(1);
    env.clock.offsetMs = 31 * 24 * 3600_000;
    await env.messaging.messages.purgeUndelivered();
    env.clock.offsetMs = 0;
    expect((await env.messaging.messages.inbox(jordi.caller)).envelopes).toEqual([]);
  });

  test('volver a dar de alta el dispositivo conserva el número y vacía lo pendiente', async () => {
    const marta = await phone(env);
    const jordi = await phone(env);
    await send(marta, jordi, 'viejo');
    const again = await phone(env, jordi.accountId);
    expect(again.deviceId).toBe(2);
    const fresh = await phone(env);
    const id = await env.messaging.devices.register(jordi.caller, {
      registrationId: 7,
      identityKey: fresh.store.state!.identity.publicKey,
      signedPreKey: { keyId: 9, publicKey: 'AQ==', signature: 'AQ==' },
      lastResortKyberPreKey: { keyId: 9, publicKey: 'AQ==', signature: 'AQ==' },
      preKeys: [],
      kyberPreKeys: [],
    });
    expect(id).toBe(jordi.deviceId);
    expect((await env.messaging.messages.inbox(jordi.caller)).envelopes).toHaveLength(0);
  });

  test('la copia cifrada se guarda, se sustituye y se borra con la cuenta', async () => {
    const marta = await phone(env);
    const jordi = await phone(env);
    await send(jordi, marta, 'hola');
    expect(await env.messaging.backups.info(marta.accountId)).toBeNull();
    await env.messaging.backups.upload(marta.accountId, Readable.from([Buffer.from('cifrado-1')]));
    await env.messaging.backups.upload(marta.accountId, Readable.from([Buffer.from('cifrado-22')]));
    expect(await env.messaging.backups.info(marta.accountId)).toMatchObject({ size: 10 });
    expect(env.blobs.objects.size).toBe(1);
    const chunks: Buffer[] = [];
    for await (const c of await env.messaging.backups.download(marta.accountId))
      chunks.push(c as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe('cifrado-22');

    await env.messaging.purgeAccount(marta.accountId);
    expect(env.blobs.objects.size).toBe(0);
    await expect(env.messaging.messages.inbox(marta.caller)).rejects.toBeInstanceOf(LumenError);
  });

  test('los adjuntos se guardan opacos, caducan a los 30 días y se borran con la cuenta', async () => {
    const marta = await phone(env);
    const id = await env.messaging.attachments.upload(
      marta.accountId,
      Readable.from([Buffer.from('bytes-cifrados')]),
    );
    const chunks: Buffer[] = [];
    for await (const c of await env.messaging.attachments.download(id)) chunks.push(c as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe('bytes-cifrados');

    const other = await env.messaging.attachments.upload(
      marta.accountId,
      Readable.from([Buffer.from('x')]),
    );
    env.clock.offsetMs = 31 * 24 * 3600_000;
    await expect(env.messaging.attachments.download(id)).rejects.toBeInstanceOf(LumenError);
    expect(await env.messaging.attachments.purgeExpired()).toBe(2);
    env.clock.offsetMs = 0;

    await env.messaging.attachments.upload(marta.accountId, Readable.from([Buffer.from('y')]));
    await env.messaging.purgeAccount(marta.accountId);
    expect(env.blobs.objects.size).toBe(0);
    await expect(env.messaging.attachments.download(other)).rejects.toBeInstanceOf(LumenError);
  });

  test('las salas de llamada dan pase 24 horas y nunca a quien está bloqueado (MSG-17)', async () => {
    const [marta, jordi, adrian] = [uuidv7(), uuidv7(), uuidv7()];
    [marta, jordi, adrian].forEach((id) => env.identity.openSession(id, uuidv7()));
    env.identity.block(marta, adrian);
    const room = await env.messaging.calls.create(marta);

    expect(await env.messaging.calls.join(room, jordi)).toEqual({
      url: 'wss://llamadas.test',
      token: `${room}:${jordi}`,
    });
    await expect(env.messaging.calls.join(room, adrian)).rejects.toBeInstanceOf(LumenError);
    await expect(env.messaging.calls.join(uuidv7(), jordi)).rejects.toBeInstanceOf(LumenError);

    env.clock.offsetMs = 25 * 3600_000;
    await expect(env.messaging.calls.join(room, jordi)).rejects.toBeInstanceOf(LumenError);
    await env.messaging.calls.purgeExpired();
    env.clock.offsetMs = 0;
    const other = await env.messaging.calls.create(marta);
    await env.messaging.purgeAccount(marta);
    await expect(env.messaging.calls.join(other, jordi)).rejects.toBeInstanceOf(LumenError);
  });
});
