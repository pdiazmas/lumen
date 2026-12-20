import assert from 'node:assert/strict';
import { before, describe, test } from 'node:test';
import { decryptStream, encryptStream, generateKey, initCrypto, STREAM_CHUNK_BYTES } from './index';

describe('Cifrado de archivos por trozos (MSG-09)', () => {
  before(() => initCrypto());

  test('ida y vuelta con varios trozos y con archivos vacíos o justos', async () => {
    const key = generateKey();
    for (const size of [0, 1, STREAM_CHUNK_BYTES, STREAM_CHUNK_BYTES * 3 + 7]) {
      const data = new Uint8Array(size).map((_, i) => i % 251);
      assert.deepEqual(await decryptStream(key, await encryptStream(key, data)), data);
    }
  });

  test('rechaza otra clave, un byte tocado o un archivo cortado', async () => {
    const key = generateKey();
    const sealed = await encryptStream(key, new Uint8Array(STREAM_CHUNK_BYTES * 2 + 1).fill(7));
    await assert.rejects(decryptStream(generateKey(), sealed));
    const tampered = sealed.slice();
    tampered[100] = tampered[100]! ^ 1;
    await assert.rejects(decryptStream(key, tampered));
    await assert.rejects(decryptStream(key, sealed.subarray(0, sealed.length - 30)));
  });
});
