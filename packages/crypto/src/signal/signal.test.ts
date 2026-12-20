import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  NodeSignalEngine,
  SignalError,
  type B64,
  type DeviceBundle,
  type EngineState,
  type RecordChanges,
  type SignalAddress,
} from './index';

const text = (value: string): B64 => Buffer.from(value, 'utf8').toString('base64');
const read = (value: B64) => Buffer.from(value, 'base64').toString('utf8');

/** Un dispositivo de prueba que persiste sus cambios como lo hará la app. */
class Device {
  readonly records: Record<string, B64> = {};
  private constructor(
    readonly engine: NodeSignalEngine,
    readonly address: SignalAddress,
    private readonly state: EngineState,
  ) {}

  static async create(name: string, deviceId = 1) {
    const engine = await NodeSignalEngine.create();
    const identity = await engine.createIdentity();
    const address = { name, deviceId };
    const state: EngineState = { identity, address, records: {} };
    await engine.open(state);
    return new Device(engine, address, state);
  }

  apply(changes: RecordChanges) {
    for (const [key, value] of Object.entries(changes)) {
      if (value === null) delete this.records[key];
      else this.records[key] = value;
    }
  }

  async bundle(): Promise<DeviceBundle> {
    const signed = await this.engine.generateSignedPreKey(1);
    const kyber = await this.engine.generateKyberPreKeys(1, 1, true);
    const preKeys = await this.engine.generatePreKeys(1, 2);
    [signed, kyber, preKeys].forEach((op) => this.apply(op.changes));
    return {
      deviceId: this.address.deviceId,
      registrationId: this.state.identity.registrationId,
      identityKey: this.identityKey,
      signedPreKey: signed.result,
      kyberPreKey: kyber.result[0]!,
      preKey: preKeys.result[0],
    };
  }

  get identityKey(): B64 {
    return this.state.identity.publicKey;
  }

  async send(to: Device, message: string) {
    const op = await this.engine.encrypt(to.address, text(message));
    this.apply(op.changes);
    return op.result;
  }

  async receive(from: Device, envelope: Awaited<ReturnType<Device['send']>>) {
    const op = await this.engine.decrypt(from.address, envelope);
    this.apply(op.changes);
    return read(op.result);
  }

  /** Simula cerrar y abrir la app: el motor se reconstruye desde lo persistido. */
  async reopen() {
    await this.engine.open({ ...this.state, records: { ...this.records } });
  }
}

async function pair() {
  const marta = await Device.create('marta');
  const jordi = await Device.create('jordi');
  const op = await marta.engine.processBundle(jordi.address, await jordi.bundle());
  marta.apply(op.changes);
  return { marta, jordi };
}

describe('Protocolo Signal (libsignal, MSG-01, SEC-17)', () => {
  test('dos dispositivos abren sesión y se escriben en ambos sentidos', async () => {
    const { marta, jordi } = await pair();
    const first = await marta.send(jordi, '¿Cenamos el viernes?');
    assert.equal(first.type, 'prekey');
    assert.equal(await jordi.receive(marta, first), '¿Cenamos el viernes?');
    const reply = await jordi.send(marta, '¡Sí! A las 21:00');
    assert.equal(reply.type, 'whisper');
    assert.equal(await marta.receive(jordi, reply), '¡Sí! A las 21:00');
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

  test('la prekey de un solo uso se borra al usarse', async () => {
    const { marta, jordi } = await pair();
    assert.ok(jordi.records['prekey:1']);
    await jordi.receive(marta, await marta.send(jordi, 'hola'));
    assert.equal(jordi.records['prekey:1'], undefined);
    assert.ok(jordi.records['kyberlr:1'], 'la de último recurso se conserva');
  });

  test('el texto cifrado no contiene el mensaje y no se puede repetir', async () => {
    const { marta, jordi } = await pair();
    const env = await marta.send(jordi, 'secreto');
    assert.equal(Buffer.from(env.body, 'base64').includes(Buffer.from('secreto')), false);
    await jordi.receive(marta, env);
    await assert.rejects(() => jordi.receive(marta, env), SignalError);
  });

  test('un tercero sin la sesión no puede descifrar', async () => {
    const { marta, jordi } = await pair();
    const eve = await Device.create('eve');
    const env = await marta.send(jordi, 'hola');
    await assert.rejects(() => eve.receive(marta, env), SignalError);
  });

  test('si cambia la identidad de un contacto se avisa hasta aceptarla', async () => {
    const { marta, jordi } = await pair();
    await jordi.receive(marta, await marta.send(jordi, 'hola'));
    const impostor = await Device.create('jordi');
    const bundle = await impostor.bundle();
    await assert.rejects(
      () => marta.engine.processBundle(jordi.address, bundle),
      (e: SignalError) => e.code === 'UNTRUSTED_IDENTITY',
    );
    marta.apply((await marta.engine.trustIdentity(jordi.address, bundle.identityKey)).changes);
    marta.apply((await marta.engine.processBundle(jordi.address, bundle)).changes);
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
