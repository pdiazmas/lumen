import { LumenError, MAX_DEVICES, type ChatContent, type IncomingEnvelope } from '@lumen/contracts';
import { createNodeOlmEngine } from '@lumen/crypto/olm';
import { initCrypto, uuidv7 } from '@lumen/crypto';
import { Readable } from 'node:stream';
import { MemoryDeviceStore, MessagingClient, type MessagingApi } from '../client';
import { MessageService } from '../messages';
import { AttachmentService } from '../attachments';
import { setupMessaging } from '../testing';

type Env = Awaited<ReturnType<typeof setupMessaging>>;

/** Un móvil de prueba: el cliente real con Olm en WebAssembly, llamando directamente a los servicios. */
async function phone(env: Env, accountId = uuidv7(), store = new MemoryDeviceStore()) {
  const caller = env.identity.openSession(accountId, uuidv7());
  const { devices, messages } = env.messaging;
  const api: MessagingApi = {
    register: async (req) => ({ deviceId: await devices.register(caller, req) }),
    uploadKeys: (req) => devices.uploadKeys(caller, req),
    keyCount: () => devices.keyCount(caller),
    bundles: (id) => devices.bundles(caller, id),
    devices: (id) => devices.list(caller, id),
    send: async (req) => ({ serverTimestamp: (await messages.send(caller, req)).toISOString() }),
    inbox: (after) => messages.inbox(caller, after),
    ack: (ids) => messages.ack(caller, ids),
  };
  const client = new MessagingClient(accountId, createNodeOlmEngine(), api, store);
  await client.start();
  return { accountId, caller, client, store, api, deviceId: client.deviceId! };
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
/** Descarga y da por guardado lo recibido, como hace la app tras escribirlo en su base. */
const receive = async (me: Phone) => {
  const { messages } = await me.client.fetch();
  await me.client.settle(messages.map((m) => m.id));
  return messages.map((m) => (m.content.kind === 'text' ? m.content.text : m.content.kind));
};

/** Pide paquetes de alguien, sin pasar de los diez por minuto que se admiten. */
async function spendKeys(env: Env, from: Phone, of: Phone, times: number) {
  for (let i = 0; i < times; i++) {
    env.clock.offsetMs += 7_000;
    await env.messaging.devices.bundles(from.caller, of.accountId);
  }
}

describe('Mensajería cifrada (MSG-01, SEC-17, SEC-18)', () => {
  let env: Env;
  /** Cierra sesión y vuelve a entrar: mismo número de dispositivo, identidad nueva. */
  const reinstall = async (who: Phone, seenBy: Phone) => {
    env.identity.closeSession(who.accountId, who.caller.sessionId);
    await env.messaging.devices.bundles(seenBy.caller, who.accountId);
    const again = await phone(env, who.accountId);
    expect(again.deviceId).toBe(who.deviceId);
    return again;
  };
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
    // Un texto merece avisar a quien tiene la app cerrada (NUC-16).
    // Lleva el sobre, para que el móvil diga quién es sin abrir la app (D-295).
    const [{ senderId, senderDeviceId, type, body }] = pending.envelopes as [IncomingEnvelope];
    expect(env.notifier.alerts).toEqual([
      { sessionId: jordi.caller.sessionId, envelope: { senderId, senderDeviceId, type, body } },
    ]);

    expect(await receive(jordi)).toEqual(['¿Cenamos el viernes?']);
    expect((await env.messaging.messages.inbox(jordi.caller)).envelopes).toHaveLength(0);
    await send(jordi, marta, 'Sí, a las 21:00');
    expect(await receive(marta)).toEqual(['Sí, a las 21:00']);
  });

  test('cada paquete gasta una clave de un solo uso y, agotadas, queda la de reserva', async () => {
    const marta = await phone(env);
    const jordi = await phone(env);
    expect(await env.messaging.devices.keyCount(jordi.caller)).toEqual({ oneTimeKeys: 50 });
    const first = await env.messaging.devices.bundles(marta.caller, jordi.accountId);
    const second = await env.messaging.devices.bundles(marta.caller, jordi.accountId);
    expect(first.devices[0]!.oneTimeKey).toBeDefined();
    expect(second.devices[0]!.oneTimeKey!.keyId).not.toBe(first.devices[0]!.oneTimeKey!.keyId);
    expect(await env.messaging.devices.keyCount(jordi.caller)).toEqual({ oneTimeKeys: 48 });

    await spendKeys(env, marta, jordi, 48);
    const [spent] = (await env.messaging.devices.bundles(marta.caller, jordi.accountId)).devices;
    expect(spent).not.toHaveProperty('oneTimeKey');
    expect(spent!.fallbackKey).toEqual(first.devices[0]!.fallbackKey);
    await send(marta, jordi, 'con la clave de reserva');
    expect(await receive(jordi)).toEqual(['con la clave de reserva']);
  });

  test('al quedar pocas claves de un solo uso, el dispositivo sube más al arrancar', async () => {
    const marta = await phone(env);
    const jordi = await phone(env);
    await spendKeys(env, marta, jordi, 40);
    await jordi.client.start();
    expect(await env.messaging.devices.keyCount(jordi.caller)).toEqual({ oneTimeKeys: 60 });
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
        envelopes: [
          {
            deviceId: jordi.deviceId,
            identityKey: jordi.store.state!.identity.identityKey,
            type: 'message',
            body: 'AA==',
          },
        ],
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

  test('al volver a entrar en el mismo móvil, el dispositivo se da de alta otra vez', async () => {
    const marta = await phone(env);
    const jordi = await phone(env);
    await send(marta, jordi, 'Hola');
    expect(await receive(jordi)).toEqual(['Hola']);
    env.identity.closeSession(jordi.accountId, jordi.caller.sessionId);

    const again = await phone(env, jordi.accountId, jordi.store);
    await send(marta, again, '¿Sigues ahí?');
    expect(await receive(again)).toEqual(['¿Sigues ahí?']);
    await send(again, marta, 'Sí');
    expect(await receive(marta)).toEqual(['Sí']);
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
    // Ni ella puede escribir con una sesión que siguiera abierta (MED-03).
    await expect(send(laia, marta, 'hola')).rejects.toMatchObject({ code: 'NOT_FOUND' });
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

  test('lo que llega con una identidad nueva se retiene y se abre al aceptarla (AUD-64)', async () => {
    const marta = await phone(env);
    const jordi = await phone(env);
    await send(jordi, marta, 'hola');
    expect(await receive(marta)).toEqual(['hola']);
    const again = await reinstall(jordi, marta);
    await send(again, marta, 'he vuelto');

    const held = await marta.client.fetch();
    expect(held.messages).toEqual([]);
    expect(held.identityChanges).toEqual([jordi.accountId]);
    // Sigue en el servidor y otra descarga no lo pierde ni se queda dando vueltas.
    expect((await env.messaging.messages.inbox(marta.caller)).envelopes).toHaveLength(1);
    expect((await marta.client.fetch()).messages).toEqual([]);

    // Antes de aceptar se puede comprobar la nueva, que es la que enseña su móvil (SEC2-12).
    const theirs = await again.client.safetyNumber(marta.accountId);
    const [old, fresh] = [
      await marta.client.safetyNumber(jordi.accountId),
      await marta.client.safetyNumber(jordi.accountId, true),
    ];
    expect(fresh!.displayable).toBe(theirs!.displayable);
    expect(old!.displayable).not.toBe(theirs!.displayable);
    expect(await marta.client.matchesScanned(jordi.accountId, theirs!.scannable, true)).toBe(true);

    await marta.client.acceptIdentity(jordi.accountId);
    expect(await receive(marta)).toEqual(['he vuelto']);
    expect((await env.messaging.messages.inbox(marta.caller)).envelopes).toEqual([]);
  });

  test('si cambian dos móviles de un contacto, se acepta solo el que se ha enseñado (R10A-01)', async () => {
    const [marta, one] = [await phone(env), await phone(env)];
    const two = await phone(env, one.accountId);
    await send(marta, one, 'hola');
    const [again, other] = [await reinstall(one, marta), await reinstall(two, marta)];
    const refused = { code: 'UNTRUSTED_IDENTITY' };
    await expect(send(marta, again, 'mi PIN')).rejects.toMatchObject(refused);
    await marta.client.safetyNumber(one.accountId, true);
    await marta.client.acceptIdentity(one.accountId);
    // La otra también hay que verla: hasta entonces no sale nada.
    await expect(send(marta, again, 'mi PIN')).rejects.toMatchObject(refused);
    expect(await receive(other)).toEqual([]);
    await marta.client.safetyNumber(one.accountId, true);
    await marta.client.acceptIdentity(one.accountId);
    await send(marta, again, 'mi PIN');
    expect([await receive(again), await receive(other)]).toEqual([['mi PIN'], ['mi PIN']]);
  });

  test('sin red el chat arranca con lo guardado y comprueba el alta al volver (ROB-23)', async () => {
    const jordi = await phone(env);
    const other = await phone(env);
    const keyCount = jordi.api.keyCount;
    jordi.api.keyCount = async () => {
      throw Object.assign(new Error('sin red'), { code: 'NETWORK' });
    };
    await jordi.client.start();
    // Sin red no se puede recibir, pero el arranque no falla ni cambia de identidad.
    await expect(receive(jordi)).rejects.toThrow('sin red');
    jordi.api.keyCount = keyCount;
    await send(other, jordi, 'ya hay red');
    expect(await receive(jordi)).toEqual(['ya hay red']);
  });

  test('si falla la subida de claves el chat arranca igual y no se crean claves de más (ROB-28)', async () => {
    const jordi = await phone(env);
    const other = await phone(env);
    const left = async () => (await env.messaging.devices.keyCount(jordi.caller)).oneTimeKeys;
    await spendKeys(env, other, jordi, 31);
    expect(await left()).toBe(19);
    const upload = jordi.api.uploadKeys;
    jordi.api.uploadKeys = async () => {
      throw new Error('sin red');
    };
    await jordi.client.start();
    await jordi.client.start();
    expect(await left()).toBe(19);
    jordi.api.uploadKeys = upload;
    await jordi.client.start();
    expect(await left()).toBe(69);
    await send(other, jordi, 'sigue funcionando');
    expect(await receive(jordi)).toEqual(['sigue funcionando']);

    // La subida llega pero se pierde la respuesta: ese lote no se vuelve a publicar después,
    // cuando parte de sus claves ya se han repartido (ROB-28b).
    await spendKeys(env, other, jordi, 50);
    jordi.api.uploadKeys = async (req) => {
      await upload(req);
      throw new Error('respuesta perdida');
    };
    await jordi.client.start();
    const published = await left();
    jordi.api.uploadKeys = upload;
    await jordi.client.start();
    await spendKeys(env, other, jordi, 50);
    const uploaded: string[] = [];
    jordi.api.uploadKeys = async (req) => {
      uploaded.push(...req.oneTimeKeys.map((key) => key.keyId));
      await upload(req);
    };
    await jordi.client.start();
    // Un lote nuevo entero: si fuese el viejo, parte de sus claves ya no estarían en el servidor.
    expect(await left()).toBe(published);
    expect(new Set(uploaded).size).toBe(50);
  });

  test('cien sobres retenidos por una identidad sin aceptar no tapan lo que llega después (ROB-27)', async () => {
    const marta = await phone(env);
    const jordi = await phone(env);
    const laia = await phone(env);
    await send(jordi, marta, 'hola');
    expect(await receive(marta)).toEqual(['hola']);
    const again = await reinstall(jordi, marta);
    for (let i = 0; i < 101; i++) await send(again, marta, `retenido ${i}`);
    await send(laia, marta, 'esto sí llega');
    expect(await receive(marta)).toEqual(['esto sí llega']);
    await marta.client.acceptIdentity(jordi.accountId);
    expect(await receive(marta)).toHaveLength(101);
  }, 60_000);

  test('no se cifra para una identidad que ha cambiado hasta aceptarla (CHAT-01)', async () => {
    const marta = await phone(env);
    const jordi = await phone(env);
    await send(marta, jordi, 'hola');
    expect(await receive(jordi)).toEqual(['hola']);
    // Marta aún tiene la sesión con la identidad anterior de Jordi.
    const again = await reinstall(jordi, marta);
    await expect(send(marta, again, 'sigues ahí')).rejects.toMatchObject({
      code: 'UNTRUSTED_IDENTITY',
    });
    expect((await env.messaging.messages.inbox(again.caller)).envelopes).toEqual([]);
    await marta.client.acceptIdentity(jordi.accountId);
    await send(marta, again, 'ahora sí');
    expect(await receive(again)).toEqual(['ahora sí']);
  });

  test('un dispositivo nuevo de un contacto conocido se apunta sin bloquear nada (SEG-44)', async () => {
    const marta = await phone(env);
    const jordi = await phone(env);
    await send(marta, jordi, 'hola');
    expect(await receive(jordi)).toEqual(['hola']);
    // El primer contacto no es un dispositivo «nuevo»: no había nada con qué comparar.
    expect(marta.client.drainNewDevices()).toEqual([]);
    expect(jordi.client.drainNewDevices()).toEqual([]);

    const tablet = await phone(env, jordi.accountId);
    expect(tablet.deviceId).not.toBe(jordi.deviceId);
    await send(marta, jordi, 'a los dos');
    expect(marta.client.drainNewDevices()).toEqual([jordi.accountId]);
    expect(await receive(tablet)).toEqual(['a los dos']);
    // Y al revés: escribe desde el dispositivo nuevo a quien solo conocía el primero.
    const laia = await phone(env);
    await send(jordi, laia, 'desde el móvil');
    await receive(laia);
    laia.client.drainNewDevices();
    await send(tablet, laia, 'desde la tableta');
    expect(await receive(laia)).toEqual(['desde la tableta']);
    expect(laia.client.drainNewDevices()).toEqual([jordi.accountId]);
  });

  test('un dispositivo nuevo en la cuenta propia se avisa, y los que ya estaban no (SEC-05)', async () => {
    const marta = await phone(env);
    const laia = await phone(env);
    await send(marta, laia, 'hola');
    expect(marta.client.drainNewDevices()).toEqual([]);

    const tablet = await phone(env, marta.accountId);
    expect(tablet.client.drainNewDevices()).toEqual([]);
    await send(marta, laia, 'otra vez');
    expect(marta.client.drainNewDevices()).toEqual([marta.accountId]);
    await send(marta, laia, 'y otra');
    expect(marta.client.drainNewDevices()).toEqual([]);
    expect(await receive(tablet)).toEqual(['otra vez', 'y otra']);
  });

  test('un grupo llega a todos los que se puede y dice qué ha pasado con el resto (SEC-07)', async () => {
    const [marta, laia, eva, jordi] = [
      await phone(env),
      await phone(env),
      await phone(env),
      await phone(env),
    ];
    await send(marta, eva, 'hola');
    await receive(eva);
    await reinstall(eva, marta);
    env.identity.block(jordi.accountId, marta.accountId);
    const everyone = [jordi, eva, laia].map((p) => p.accountId);
    const report = await marta.client.sendToMany(everyone, content('para todos'));
    expect(report).toMatchObject({
      unreachable: [jordi.accountId],
      untrusted: [eva.accountId],
      failed: [],
    });
    expect(await receive(laia)).toEqual(['para todos']);
  });

  test('si no se puede guardar el estado del cifrado, el envío falla y el siguiente funciona (EST-81)', async () => {
    const store = new MemoryDeviceStore();
    const marta = await phone(env, uuidv7(), store);
    const jordi = await phone(env);
    await send(marta, jordi, 'uno');
    const save = store.applyChanges.bind(store);
    store.applyChanges = async () => {
      store.applyChanges = save;
      throw new Error('disco lleno');
    };
    await expect(send(marta, jordi, 'dos')).rejects.toThrow('disco lleno');
    // La memoria no se quedó por delante del disco: lo siguiente se descifra sin huecos.
    await send(marta, jordi, 'tres');
    expect(await receive(jordi)).toEqual(['uno', 'tres']);
    const restarted = await phone(env, marta.accountId, store);
    await send(restarted, jordi, 'cuatro');
    expect(await receive(jordi)).toEqual(['cuatro']);
  });

  test('si no se puede guardar al recibir, el mensaje no se pierde: llega en la siguiente descarga (EST-81b)', async () => {
    const store = new MemoryDeviceStore();
    const marta = await phone(env);
    const jordi = await phone(env, uuidv7(), store);
    await send(marta, jordi, 'uno');
    const save = store.applyChanges.bind(store);
    store.applyChanges = async () => {
      store.applyChanges = save;
      throw new Error('disco lleno');
    };
    const first = await jordi.client.fetch();
    expect(first.messages).toEqual([]);
    expect(first.unreadableFrom).toEqual([]);
    expect(await receive(jordi)).toEqual(['uno']);
  });

  test('dos primeros mensajes a la vez: los dos se leen y la conversación sigue', async () => {
    const marta = await phone(env);
    const jordi = await phone(env);
    await Promise.all([send(marta, jordi, 'hola Jordi'), send(jordi, marta, 'hola Marta')]);
    expect(await receive(marta)).toEqual(['hola Marta']);
    expect(await receive(jordi)).toEqual(['hola Jordi']);
    // Cada uno abrió su sesión: lo siguiente llega por cualquiera de las dos.
    await send(marta, jordi, 'qué casualidad');
    await send(jordi, marta, 'ya ves');
    await send(marta, jordi, 'sí');
    expect(await receive(jordi)).toEqual(['qué casualidad', 'sí']);
    expect(await receive(marta)).toEqual(['ya ves']);
  });

  test('con la sesión abierta, escribir no gasta claves de un solo uso del otro (EST-22)', async () => {
    const marta = await phone(env);
    const jordi = await phone(env);
    await send(marta, jordi, 'uno');
    const after = (await env.messaging.devices.keyCount(jordi.caller)).oneTimeKeys;
    await send(marta, jordi, 'dos');
    await send(marta, jordi, 'tres');
    expect((await env.messaging.devices.keyCount(jordi.caller)).oneTimeKeys).toBe(after);
    expect(await receive(jordi)).toEqual(['uno', 'dos', 'tres']);
  });

  test('lo descifrado sale otra vez hasta que la app confirma que lo guardó (ROB-17)', async () => {
    const marta = await phone(env);
    const jordi = await phone(env);
    await send(jordi, marta, 'no me pierdas');
    // La app se cierra después de descargar y antes de guardar: el servidor ya no lo tiene.
    const first = await marta.client.fetch();
    expect(first.messages).toHaveLength(1);
    expect((await env.messaging.messages.inbox(marta.caller)).envelopes).toEqual([]);
    expect(await receive(marta)).toEqual(['no me pierdas']);
    expect(await receive(marta)).toEqual([]);
  });

  test('enviar y recibir a la vez no pisa la sesión (ROB-18)', async () => {
    const marta = await phone(env);
    const jordi = await phone(env);
    await send(jordi, marta, 'uno');
    // Lanzados a la vez, se atienden de uno en uno y en orden: primero la descarga.
    const [got] = await Promise.all([
      receive(marta),
      send(marta, jordi, 'dos'),
      send(marta, jordi, 'tres'),
    ]);
    expect(got).toEqual(['uno']);
    expect(await receive(jordi)).toEqual(['dos', 'tres']);
    await send(jordi, marta, 'cuatro');
    expect(await receive(marta)).toEqual(['cuatro']);
  });

  test('volver a dar de alta el dispositivo conserva el número y vacía lo pendiente', async () => {
    const marta = await phone(env);
    const jordi = await phone(env);
    await send(marta, jordi, 'viejo');
    const again = await phone(env, jordi.accountId);
    expect(again.deviceId).toBe(2);
    const fresh = await phone(env);
    const id = await env.messaging.devices.register(jordi.caller, {
      ...fresh.store.state!.identity,
      fallbackKey: (await env.messaging.devices.bundles(marta.caller, fresh.accountId)).devices[0]!
        .fallbackKey,
      oneTimeKeys: [],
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

    const other = uuidv7();
    const evidence = [{ sentAt: new Date().toISOString(), text: 'mensaje denunciado' }];
    const report = { reason: 'spam' as const, messages: evidence };
    const { reports } = env.messaging;
    const filed = [
      await reports.create(marta.accountId, { ...report, accountId: other }),
      await reports.create(other, { ...report, accountId: marta.accountId }),
    ];

    const broken = jest.spyOn(env.blobs, 'delete').mockRejectedValueOnce(new Error('almacén'));
    await expect(env.messaging.backups.remove(marta.accountId)).rejects.toThrow('almacén');
    broken.mockRestore();
    await env.messaging.purgeAccount(marta.accountId);
    // No queda de quién eran, y los mensajes denunciados duran lo que su caso (TRV-22).
    const told = async () => (await reports.evidence('cuenta', '', filed)).messages.length;
    expect(await reports.against(marta.accountId)).toEqual([]);
    expect(await told()).toBe(2);
    env.clock.offsetMs += 31 * 86_400_000;
    await reports.purgeExpired(async () => new Set([filed[1]!]));
    expect(await told()).toBe(1);
    await reports.purgeExpired(async () => new Set());
    expect(await told()).toBe(0);
    expect(env.blobs.objects.size).toBe(0);
    await expect(env.messaging.messages.inbox(marta.caller)).rejects.toBeInstanceOf(LumenError);
  });

  test('una cuenta no puede tener subido más que su cupo de adjuntos (SEG-17)', async () => {
    const marta = await phone(env);
    const limited = new AttachmentService(env.ctx, 10);
    const bytes = (n: number) => Readable.from([Buffer.alloc(n)]);
    await limited.upload(marta.accountId, bytes(8));
    await expect(limited.upload(marta.accountId, bytes(3))).rejects.toMatchObject({
      code: 'PAYLOAD_TOO_LARGE',
    });
    await limited.upload(marta.accountId, bytes(2));
    await expect(limited.upload(marta.accountId, bytes(1))).rejects.toMatchObject({
      code: 'PAYLOAD_TOO_LARGE',
    });
  });

  test('los adjuntos se guardan opacos, caducan a los 30 días y se borran con la cuenta', async () => {
    const marta = await phone(env);
    const id = await env.messaging.attachments.upload(
      marta.accountId,
      Readable.from([Buffer.from('bytes-cifrados')]),
    );
    const chunks: Buffer[] = [];
    for await (const c of await env.messaging.attachments.download(id, marta.accountId))
      chunks.push(c as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe('bytes-cifrados');

    const other = await env.messaging.attachments.upload(
      marta.accountId,
      Readable.from([Buffer.from('x')]),
    );
    env.clock.offsetMs = 31 * 24 * 3600_000;
    await expect(env.messaging.attachments.download(id, marta.accountId)).rejects.toBeInstanceOf(
      LumenError,
    );
    // Si el almacén falla, la siguiente pasada aún sabe qué archivos quedan (ROB-03).
    const broken = jest.spyOn(env.blobs, 'delete').mockRejectedValueOnce(new Error('almacén'));
    await expect(env.messaging.attachments.purgeExpired()).rejects.toThrow('Han fallado 1 de 2');
    broken.mockRestore();
    expect(await env.messaging.attachments.purgeExpired()).toBe(1);
    env.clock.offsetMs = 0;

    await env.messaging.attachments.upload(marta.accountId, Readable.from([Buffer.from('y')]));
    await env.messaging.purgeAccount(marta.accountId);
    expect(env.blobs.objects.size).toBe(0);
    await expect(env.messaging.attachments.download(other, marta.accountId)).rejects.toBeInstanceOf(
      LumenError,
    );
  });

  test('una cuenta sube tres archivos a la vez como mucho, y luego puede seguir (SRV-07)', async () => {
    const marta = await phone(env);
    const { attachments } = env.messaging;
    const slow = [1, 2, 3].map(() => new Readable({ read: () => undefined }));
    const uploads = slow.map((body) => attachments.upload(marta.accountId, body));
    const fourth = () => attachments.upload(marta.accountId, Readable.from([Buffer.from('x')]));
    await expect(fourth()).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    for (const body of slow) {
      body.push(Buffer.from('y'));
      body.push(null);
    }
    await Promise.all(uploads);
    await expect(fourth()).resolves.toBeDefined();
  });

  test('una copia vacía no sustituye a la buena (SRV-17)', async () => {
    const marta = await phone(env);
    const { backups } = env.messaging;
    await backups.upload(marta.accountId, Readable.from([Buffer.from('copia')]));
    await expect(backups.upload(marta.accountId, Readable.from([]))).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    expect(await backups.info(marta.accountId)).toMatchObject({ size: 5 });
    expect(env.blobs.objects.size).toBe(1);
  });

  test('ningún archivo de copia se queda para siempre (SRV-08, R5B-06)', async () => {
    const marta = await phone(env);
    const { backups } = env.messaging;
    const upload = () => backups.upload(marta.accountId, Readable.from([Buffer.from('copia')]));
    await upload();
    // La anterior no se puede borrar ahora: la nueva vale igual y la vieja se borra después.
    jest.spyOn(env.blobs, 'delete').mockRejectedValueOnce(new Error('almacén'));
    await upload();
    expect(env.blobs.objects.size).toBe(2);
    // Se corta al apuntarla, y otra acaba de subir con la cuenta ya borrada.
    jest.spyOn(env.ctx.db, 'transaction').mockRejectedValueOnce(new Error('base'));
    await expect(upload()).rejects.toThrow('base');
    env.identity.sessions.delete(marta.accountId);
    await expect(upload()).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect(env.blobs.objects.size).toBe(4);
    await backups.purgeLoose();
    expect(env.blobs.objects.size).toBe(4);
    env.clock.offsetMs += 25 * 3600_000;
    await backups.purgeLoose();
    expect(env.blobs.objects.size).toBe(1);
    await backups.remove(marta.accountId);
    expect(env.blobs.objects.size).toBe(0);
  });

  test('a un móvil apagado no se le llena la bandeja sin fin (DAT-01, R3A-01)', async () => {
    const [marta, laia] = [await phone(env), await phone(env)];
    const jordi = await phone(env);
    const { devices } = env.messaging;
    const messages = new MessageService(env.ctx, devices, {
      waiting: 2,
      waitingBytes: 5_000,
      senderBytes: 12_000,
      pageBytes: 6_000,
    });
    const [device] = (await devices.list(marta.caller, jordi.accountId)).devices;
    const post = (from: typeof marta, text: string) =>
      messages.send(from.caller, {
        recipientId: jordi.accountId,
        envelopes: [{ ...device!, type: 'message', body: Buffer.from(text).toString('base64') }],
      });
    await post(laia, 'de Laia');
    for (const text of ['uno', 'dos', 'tres']) await post(marta, text);
    // Sale lo más antiguo de quien escribe, y nadie se queda sin poder escribirle.
    const { envelopes } = await messages.inbox(jordi.caller);
    expect(envelopes.map((e) => Buffer.from(e.body, 'base64').toString())).toEqual([
      'de Laia',
      'dos',
      'tres',
    ]);
    // También cuenta lo que ocupan, y la página se corta por peso (R5B-02, R5B-03).
    const big = (letter: string) => letter.repeat(4_000);
    await post(laia, big('l'));
    for (const letter of ['a', 'b', 'c']) await post(marta, big(letter));
    const first = await messages.inbox(jordi.caller);
    const starts = (page: typeof first) =>
      page.envelopes.map((e) => Buffer.from(e.body, 'base64').toString()[0]);
    expect([starts(first), first.more]).toEqual([['d', 'l'], true]);
    const next = await messages.inbox(jordi.caller, first.envelopes.at(-1)!.id);
    expect([starts(next), next.more]).toEqual([['b'], true]);
  });

  test('repartido entre muchos móviles, una cuenta tampoco llena la base (R5B-02)', async () => {
    const [marta, laia] = [await phone(env), await phone(env)];
    const { devices } = env.messaging;
    const limits = { waiting: 100, waitingBytes: 1e6, senderBytes: 12_000, pageBytes: 1e6 };
    const messages = new MessageService(env.ctx, devices, limits);
    const [device] = (await devices.list(marta.caller, laia.accountId)).devices;
    const post = (size = 8_000) =>
      messages.send(marta.caller, {
        recipientId: laia.accountId,
        envelopes: [{ ...device!, type: 'message', body: Buffer.alloc(size).toString('base64') }],
      });
    await post();
    await post();
    await expect(post()).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    // Escribir poco cada vez tampoco lo salta (R10A-02).
    env.clock.offsetMs += 60_000;
    await expect(
      (async () => {
        for (let i = 0; i < 10; i++) await post(3_000);
      })(),
    ).rejects.toMatchObject({ code: 'RATE_LIMITED' });
  });

  test('las claves de una persona no se vacían, y se puede escribir a muchas (R5B-05)', async () => {
    const [marta, laia, jordi] = [await phone(env), await phone(env), await phone(env)];
    const { devices } = env.messaging;
    for (let i = 0; i < 10; i++) await devices.bundles(marta.caller, laia.accountId);
    await expect(devices.bundles(marta.caller, laia.accountId)).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
    expect((await devices.bundles(marta.caller, jordi.accountId)).devices).toHaveLength(1);
  });

  test('la copia de los datos no trae el cuerpo de los sobres (R5B-01)', async () => {
    const [marta, jordi] = [await phone(env), await phone(env)];
    await send(jordi, marta, 'hola');
    const select = jest.spyOn(env.ctx.db, 'select');
    const copy = await env.messaging.exportAccount(marta.accountId);
    expect(copy.pendingMessages).toHaveLength(1);
    for (const [columns] of select.mock.calls)
      expect(Object.keys(columns ?? { body: 0 })).not.toContain('body');
    select.mockRestore();
  });

  test('tras bloquear, lo que esperaba no se entrega, y lo de los demás sí (SRV2-06)', async () => {
    const [marta, jordi, laia] = [await phone(env), await phone(env), await phone(env)];
    await send(jordi, marta, 'de Jordi');
    await send(laia, marta, 'de Laia');
    await env.messaging.onBlocked(marta.accountId, jordi.accountId);
    expect(await receive(marta)).toEqual(['de Laia']);
  });

  test('un móvil dado de alta mientras se miran las sesiones no se borra (DAT-12)', async () => {
    const marta = await phone(env);
    const accountId = uuidv7();
    const old = await phone(env, accountId);
    const open = env.identity.openSessionIds.bind(env.identity);
    let fresh: Phone | null = null;
    jest.spyOn(env.identity, 'openSessionIds').mockImplementationOnce(async (id) => {
      const before = await open(id);
      fresh = await phone(env, accountId);
      return before;
    });
    await env.messaging.devices.list(marta.caller, accountId);
    const { devices } = await env.messaging.devices.list(marta.caller, accountId);
    expect(devices.map((d) => d.deviceId)).toEqual([old.deviceId, fresh!.deviceId]);
  });

  test('con más móviles de los que caben se retira el más antiguo (SRV-10)', async () => {
    const accountId = uuidv7();
    const first = await phone(env, accountId);
    for (let i = 0; i < MAX_DEVICES; i++) {
      env.clock.offsetMs += 1_000;
      await phone(env, accountId);
    }
    const marta = await phone(env);
    const { devices } = await env.messaging.devices.list(marta.caller, accountId);
    expect(devices).toHaveLength(MAX_DEVICES);
    await expect(env.messaging.devices.requireOwn(first.caller)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  }, 30_000);

  test('lo de una sesión cerrada se borra aunque nadie escriba a esa cuenta (SRV2-08)', async () => {
    const marta = await phone(env);
    env.identity.closeSession(marta.accountId, marta.caller.sessionId);
    await env.messaging.devices.purgeClosed();
    await expect(env.messaging.devices.requireOwn(marta.caller)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  test('un miembro con claves rotas no hace fallar el envío al grupo (SRV2-03)', async () => {
    const [marta, jordi, bad] = [await phone(env), await phone(env), await phone(env)];
    const { api } = marta;
    const real = api.bundles;
    api.bundles = async (id) => {
      const found = await real(id);
      if (id !== bad.accountId) return found;
      const signature = Buffer.alloc(64, 1).toString('base64');
      return {
        ...found,
        devices: found.devices.map((d) => ({
          ...d,
          fallbackKey: { ...d.fallbackKey, signature },
          oneTimeKey: d.oneTimeKey && { ...d.oneTimeKey, signature },
        })),
      };
    };
    const report = await marta.client.sendToMany([jordi.accountId, bad.accountId], content('hola'));
    expect(report).toMatchObject({ failed: [], unreachable: [bad.accountId] });
    expect(await receive(jordi)).toEqual(['hola']);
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

  test('un móvil no confirma los sobres de otro de su cuenta', async () => {
    const [marta, jordi] = [await phone(env), await phone(env)];
    const tablet = await phone(env, jordi.accountId);
    await send(marta, jordi, 'x');
    const { envelopes } = await env.messaging.messages.inbox(jordi.caller);
    await env.messaging.messages.ack(
      tablet.caller,
      envelopes.map((e) => e.id),
    );
    expect((await env.messaging.messages.inbox(jordi.caller)).envelopes).toHaveLength(1);
  });
  const envelope = (to: Phone) => ({
    recipientId: to.accountId,
    envelopes: [
      {
        deviceId: to.deviceId,
        identityKey: to.store.state!.identity.identityKey,
        type: 'message' as const,
        body: 'AA==',
      },
    ],
  });
  test('un sobre para una identidad sustituida se rechaza', async () => {
    const [marta, jordi] = [await phone(env), await phone(env)];
    const old = envelope(jordi);
    await reinstall(jordi, marta);
    await expect(env.messaging.messages.send(marta.caller, old)).rejects.toMatchObject({
      code: 'DEVICES_CHANGED',
    });
  });
  test('si la identidad cambia mientras se envía, tampoco se guarda', async () => {
    const [marta, jordi] = [await phone(env), await phone(env)];
    const old = envelope(jordi);
    const db = env.ctx.db as unknown as { transaction: (...a: unknown[]) => Promise<unknown> };
    const real = db.transaction.bind(db);
    db.transaction = async (...a) => {
      db.transaction = real;
      await reinstall(jordi, marta);
      return real(...a);
    };
    await expect(env.messaging.messages.send(marta.caller, old)).rejects.toMatchObject({
      code: 'DEVICES_CHANGED',
    });
  });
});
