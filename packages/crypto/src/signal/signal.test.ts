import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { SignalDevice } from './index';

const enc = new TextEncoder();
const dec = new TextDecoder();

describe('Protocolo Signal (libsignal)', () => {
  test('dos dispositivos establecen sesión y se escriben en ambos sentidos', async () => {
    const marta = await SignalDevice.create('marta');
    const jordi = await SignalDevice.create('jordi');
    const bundle = await jordi.publishBundle();
    await marta.startSession(jordi.address, bundle);

    const first = await marta.encrypt(jordi.address, enc.encode('¿Cenamos el viernes?'));
    assert.equal(first.type, 'prekey');
    assert.equal(dec.decode(await jordi.decrypt(marta.address, first)), '¿Cenamos el viernes?');

    const reply = await jordi.encrypt(marta.address, enc.encode('¡Sí! A las 21:00'));
    assert.equal(reply.type, 'whisper');
    assert.equal(dec.decode(await marta.decrypt(jordi.address, reply)), '¡Sí! A las 21:00');
  });

  test('el texto cifrado no contiene el mensaje y no se puede repetir', async () => {
    const a = await SignalDevice.create('a');
    const b = await SignalDevice.create('b');
    await a.startSession(b.address, await b.publishBundle());
    const env = await a.encrypt(b.address, enc.encode('secreto'));
    assert.equal(Buffer.from(env.body).includes(Buffer.from('secreto')), false);
    await b.decrypt(a.address, env);
    await assert.rejects(() => b.decrypt(a.address, env));
  });

  test('un tercero sin la sesión no puede descifrar', async () => {
    const a = await SignalDevice.create('a');
    const b = await SignalDevice.create('b');
    const eve = await SignalDevice.create('eve');
    await a.startSession(b.address, await b.publishBundle());
    const env = await a.encrypt(b.address, enc.encode('hola'));
    await assert.rejects(() => eve.decrypt(a.address, env));
  });
});
