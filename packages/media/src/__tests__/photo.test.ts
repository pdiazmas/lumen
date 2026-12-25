import { MAX_PHOTO_BYTES } from '@lumen/contracts';
import { readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import sharp from 'sharp';
import { cleanPhoto } from '../index';
import { lightQueue } from '../queue';

const waiting = async () =>
  (await readdir(tmpdir())).filter((name) => name.startsWith('lumen-foto-')).length;

const photo = () =>
  sharp({ create: { width: 600, height: 400, channels: 3, background: '#888' } })
    .withExif({ IFD0: { Artist: 'Marta Soler' } })
    .jpeg()
    .toBuffer();

describe('fotos (SEC-31, PEQ-01)', () => {
  test('esperan su turno en el disco, salen sin metadatos y no dejan rastro', async () => {
    const before = await waiting();
    let free = () => {};
    const busy = lightQueue(() => new Promise<void>((resolve) => (free = resolve)));
    const original = await photo();
    const uploads = [1, 2, 3].map(() => cleanPhoto(Readable.from([original])));
    while ((await waiting()) < before + 3) await new Promise((resolve) => setTimeout(resolve, 5));
    free();
    await busy;
    const [first] = await Promise.all(uploads);
    expect(first!.info).toMatchObject({ width: 600, height: 400 });
    expect((await sharp(first!.data).metadata()).exif).toBeUndefined();
    expect(await waiting()).toBe(before);
  });

  test('lo que no es una foto o pesa demasiado se rechaza y se borra', async () => {
    const before = await waiting();
    await expect(cleanPhoto(Readable.from([Buffer.from('<svg/>')]))).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    const heavy = Readable.from([Buffer.alloc(MAX_PHOTO_BYTES), Buffer.alloc(1)]);
    await expect(cleanPhoto(heavy)).rejects.toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
    // Con el disco lleno la foto no tiene la culpa: se pide que se repita luego (REP-02).
    const full = new Readable({
      read() {
        this.destroy(Object.assign(new Error('write'), { code: 'ENOSPC' }));
      },
    });
    await expect(cleanPhoto(full)).rejects.toMatchObject({ code: 'MEDIA_UNAVAILABLE' });
    expect(await waiting()).toBe(before);
  });
});
