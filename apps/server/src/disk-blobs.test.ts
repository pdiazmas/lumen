import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { text } from 'node:stream/consumers';
import { DiskBlobStore } from './disk-blobs';

describe('DiskBlobStore (desarrollo sin S3)', () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'lumen-blobs-'));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  test('lo subido sigue ahí con otra instancia (como tras reiniciar) y se lee por trozos', async () => {
    expect(await new DiskBlobStore(dir).put('social/a', Readable.from(['hola mundo']), 100)).toBe(
      10,
    );
    const again = new DiskBlobStore(dir);
    expect(await text(await again.get('social/a'))).toBe('hola mundo');
    expect(await text(await again.get('social/a', { start: 5, end: 9 }))).toBe('mundo');
    await again.delete('social/a');
    await expect(again.get('social/a')).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  test('rechaza lo que pasa del límite sin dejar restos, y ninguna clave sale de la carpeta', async () => {
    const store = new DiskBlobStore(dir);
    await expect(store.put('x', Readable.from(['0123456789']), 5)).rejects.toMatchObject({
      code: 'PAYLOAD_TOO_LARGE',
    });
    await store.put('../../fuera', Readable.from(['a']), 5);
    const files = await readdir(dir);
    expect(files).toHaveLength(1);
    expect(files[0]).toMatch(/^[0-9a-f]{64}$/);
  });
});
