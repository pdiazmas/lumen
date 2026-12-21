import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  createNodeOlmEngine,
  E2eError,
  recordKey,
  type B64,
  type DeviceBundle,
  type E2eAddress,
  type EngineState,
  type Envelope,
  type OlmEngine,
  type RecordChanges,
} from './node';

const text = (value: string): B64 => Buffer.from(value, 'utf8').toString('base64');
const read = (value: B64) => Buffer.from(value, 'base64').toString('utf8');

/** Un dispositivo de prueba que persiste sus cambios como lo hará la app. */
class Device {
  readonly records: Record<string, string> = {};
  private constructor(
    readonly engine: OlmEngine,
    readonly address: E2eAddress,
    private readonly state: EngineState,
  ) {}

  static async create(name: string, deviceId = 1) {
    const engine = createNodeOlmEngine();
    const created = await engine.createIdentity();
    const address = { name, deviceId };
    const state: EngineState = { identity: created.result, address, records: {} };
    const device = new Device(engine, address, state);
    device.apply(created.changes);
    await device.reopen();
    return device;
  }

  apply(changes: RecordChanges) {
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) delete this.records[key];
      else this.records[key] = value;
    }
  }

  async bundle(oneTimeKeys = 2): Promise<DeviceBundle> {
    const fallback = await this.engine.rotateFallbackKey();
    this.apply(fallback.changes);
    const keys = oneTimeKeys ? await this.engine.generateOneTimeKeys(oneTimeKeys) : null;
    if (keys) this.apply(keys.changes);
    return {
      deviceId: this.address.deviceId,
      identityKey: this.identityKey,
      signingKey: this.state.identity.signingKey,
      fallbackKey: fallback.result,
      ...(keys ? { oneTimeKey: keys.result[0] } : {}),
    };
  }

  get identityKey(): B64 {
    return this.state.identity.identityKey;
  }

  async send(to: Device, message: string) {
    const op = await this.engine.encrypt(to.address, text(message));
    this.apply(op.changes);
    return op.result;
  }

  async receive(from: Device, envelope: Envelope) {
    const op = await this.engine.decrypt(from.address, envelope);
    this.apply(op.changes);
    return read(op.result);
  }

  /** Simula cerrar y abrir la app: el motor se reconstruye desde lo persistido. */
  async reopen() {
    await this.engine.open({ ...this.state, records: { ...this.records } });
  }
}

async function pair(oneTimeKeys = 2) {
  const marta = await Device.create('marta');
  const jordi = await Device.create('jordi');
  const op = await marta.engine.processBundle(jordi.address, await jordi.bundle(oneTimeKeys));
  marta.apply(op.changes);
  return { marta, jordi };
}

describe('Mensajería cifrada con Olm (vodozemac, MSG-01, SEC-17)', () => {
  test('dos dispositivos abren sesión y se escriben en ambos sentidos', async () => {
    const { marta, jordi } = await pair();
    const first = await marta.send(jordi, '¿Cenamos el viernes?');
    assert.equal(first.type, 'prekey');
    assert.equal(await jordi.receive(marta, first), '¿Cenamos el viernes?');
    const second = await marta.send(jordi, 'Di algo');
    assert.equal(second.type, 'prekey', 'sin respuesta aún, sigue siendo mensaje inicial');
    assert.equal(await jordi.receive(marta, second), 'Di algo');
    const reply = await jordi.send(marta, '¡Sí! A las 21:00');
    assert.equal(reply.type, 'message');
    // Tal como llega del servidor, con sus otros campos: el motor solo pasa al núcleo tipo y cuerpo.
    const delivered = { ...reply, id: 'sobre-1', serverTimestamp: '2026-12-21T12:00:00Z' };
    assert.equal(await marta.receive(jordi, delivered), '¡Sí! A las 21:00');
    assert.equal((await marta.send(jordi, 'Perfecto')).type, 'message');
    assert.equal(await marta.engine.hasSession(jordi.address), true);
  });

  test('el estado persistido basta para seguir tras reabrir la app', async () => {
    const { marta, jordi } = await pair();
    await jordi.receive(marta, await marta.send(jordi, 'uno'));
    await marta.reopen();
    await jordi.reopen();
    assert.equal(await marta.receive(jordi, await jordi.send(marta, 'dos')), 'dos');
    assert.equal(await jordi.receive(marta, await marta.send(jordi, 'tres')), 'tres');
  });

  test('sin claves de un solo uso se abre sesión con la de reserva', async () => {
    const { marta, jordi } = await pair(0);
    assert.equal(await jordi.receive(marta, await marta.send(jordi, 'hola')), 'hola');
  });

  test('el texto cifrado no contiene el mensaje y no se puede repetir', async () => {
    const { marta, jordi } = await pair();
    const env = await marta.send(jordi, 'secreto');
    assert.equal(Buffer.from(env.body, 'base64').includes(Buffer.from('secreto')), false);
    await jordi.receive(marta, env);
    const reply = await jordi.send(marta, 'vale');
    await marta.receive(jordi, reply);
    await assert.rejects(
      () => marta.receive(jordi, reply),
      (e: E2eError) => e.code === 'DUPLICATE_MESSAGE',
    );
  });

  test('un fallo no cambia el estado guardado', async () => {
    const { marta, jordi } = await pair();
    const before = { ...jordi.records };
    await assert.rejects(() =>
      jordi.engine.decrypt(marta.address, { type: 'message', body: text('basura') }),
    );
    await jordi.reopen();
    assert.deepEqual(jordi.records, before);
  });

  test('un tercero sin la sesión no puede descifrar', async () => {
    const { marta, jordi } = await pair();
    const eve = await Device.create('eve');
    const env = await marta.send(jordi, 'hola');
    await assert.rejects(() => eve.receive(marta, env), E2eError);
  });

  test('una clave de un solo uso firmada por otro se rechaza', async () => {
    const marta = await Device.create('marta');
    const jordi = await Device.create('jordi');
    const eve = await Device.create('eve');
    const bundle = { ...(await jordi.bundle()), oneTimeKey: (await eve.bundle()).oneTimeKey };
    await assert.rejects(() => marta.engine.processBundle(jordi.address, bundle), E2eError);
    assert.equal(await marta.engine.hasSession(jordi.address), false);
  });

  test('si cambia la identidad de un contacto se avisa hasta aceptarla', async () => {
    const { marta, jordi } = await pair();
    await jordi.receive(marta, await marta.send(jordi, 'hola'));
    const impostor = await Device.create('jordi');
    const bundle = await impostor.bundle();
    await assert.rejects(
      () => marta.engine.processBundle(jordi.address, bundle),
      (e: E2eError) => e.code === 'UNTRUSTED_IDENTITY',
    );
    // Lo mismo si es él quien escribe primero con la identidad nueva.
    const martaBundle = await marta.bundle();
    impostor.apply((await impostor.engine.processBundle(marta.address, martaBundle)).changes);
    await assert.rejects(
      async () => marta.receive(jordi, await impostor.send(marta, 'soy yo')),
      (e: E2eError) => e.code === 'UNTRUSTED_IDENTITY',
    );
    assert.equal(marta.records[recordKey.identity(jordi.address)], jordi.identityKey);

    marta.apply((await marta.engine.trustIdentity(jordi.address, bundle.identityKey)).changes);
    marta.apply((await marta.engine.processBundle(jordi.address, await impostor.bundle())).changes);
    assert.equal(await impostor.receive(marta, await marta.send(impostor, 'ok')), 'ok');
  });

  test('el número de seguridad coincide en los dos lados y el QR se comprueba', async () => {
    const { marta, jordi } = await pair();
    const martaKey = marta.identityKey;
    const jordiKey = jordi.identityKey;
    const deMarta = await marta.engine.safetyNumber('jordi', jordiKey);
    const deJordi = await jordi.engine.safetyNumber('marta', martaKey);
    assert.equal(deMarta.displayable, deJordi.displayable);
    assert.match(deMarta.displayable, /^\d{60}$/);
    assert.equal(await marta.engine.matchesScanned('jordi', jordiKey, deJordi.scannable), true);
    const otro = await Device.create('otro');
    const falso = await otro.engine.safetyNumber('marta', martaKey);
    assert.equal(await marta.engine.matchesScanned('jordi', jordiKey, falso.scannable), false);
  });
});
