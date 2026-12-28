import { generateKey, initCrypto, STREAM_CHUNK_BYTES } from '@lumen/crypto';
import { open, seal } from './backup';

async function collect(source: AsyncIterable<Buffer>) {
  const parts: Buffer[] = [];
  for await (const part of source) parts.push(part);
  return Buffer.concat(parts);
}

async function* inPieces(data: Buffer, size: number) {
  for (let i = 0; i < data.length; i += size) yield data.subarray(i, i + size);
}

describe('cifrado de las copias de seguridad (NFR-16)', () => {
  beforeAll(() => initCrypto());
  const dump = Buffer.from(Array.from({ length: 3 * STREAM_CHUNK_BYTES + 123 }, (_, i) => i % 251));

  test('lo que se cifra se recupera igual, llegue en trozos de cualquier tamaño', async () => {
    const key = generateKey();
    const sealed = await collect(seal(key, inPieces(dump, 10_000)));
    expect(sealed.includes(dump.subarray(0, 64))).toBe(false);
    expect(await collect(open(key, inPieces(sealed, 7_777)))).toEqual(dump);
  });

  test('una copia cortada, tocada o con otra clave no se restaura', async () => {
    const key = generateKey();
    const sealed = await collect(seal(key, inPieces(dump, 50_000)));
    const tampered = Buffer.from(sealed);
    tampered[tampered.length - 10]! ^= 1;
    await expect(collect(open(key, inPieces(sealed.subarray(0, -200), 4096)))).rejects.toThrow();
    await expect(collect(open(key, inPieces(tampered, 4096)))).rejects.toThrow();
    await expect(collect(open(generateKey(), inPieces(sealed, 4096)))).rejects.toThrow();
  });

  test('una base vacía también se copia', async () => {
    const key = generateKey();
    const sealed = await collect(seal(key, inPieces(Buffer.alloc(0), 1)));
    expect(await collect(open(key, inPieces(sealed, 5)))).toEqual(Buffer.alloc(0));
  });
});
