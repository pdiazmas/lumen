import { execFileSync } from 'node:child_process';
import { createReadStream, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { NudityClassifier } from '../nudity';

const PHOTOS = join(__dirname, '../../../../apps/mobile/assets/photos');
const classifier = new NudityClassifier();
const dir = mkdtempSync(join(tmpdir(), 'lumen-prueba-'));

afterAll(() => rmSync(dir, { recursive: true }));

const classify = (path: string, contentType: string) =>
  classifier.classifyMedia({ stream: createReadStream(path), contentType, size: 0, range: null });

describe('desnudos en fotos y vídeos (TRV-07)', () => {
  it('las fotos corrientes no se señalan', async () => {
    const names = ['pilar-social', 'pilar-citas', 'rest-sushi'];
    const photos = () =>
      Promise.all(names.map((n) => classify(join(PHOTOS, `${n}.jpg`), 'image/jpeg')));
    const first = await photos();
    for (const found of first) expect(found!.score).toBeLessThan(0.1);
    expect(new Set(first.map((found) => found!.score)).size).toBe(3);
  }, 60_000);

  it('de un vídeo se miran imágenes repartidas', async () => {
    const video = join(dir, 'v.mp4');
    execFileSync('ffmpeg', [
      ...['-v', 'error', '-loop', '1', '-i', join(PHOTOS, 'pilar-citas.jpg'), '-t', '2'],
      ...['-vf', 'scale=320:320', '-pix_fmt', 'yuv420p', video],
    ]);
    const found = await classify(video, 'video/mp4');
    expect(found!.score).toBeGreaterThan(0);
    expect(found!.score).toBeLessThan(0.1);
  }, 60_000);

  it('lo que no es una imagen se deja pasar, y un archivo roto falla', async () => {
    expect(
      await classifier.classifyMedia({
        ...{ stream: Readable.from(['x']), contentType: 'audio/mp4', size: 1, range: null },
      }),
    ).toBeNull();
    await expect(
      classifier.classifyMedia({
        ...{
          stream: Readable.from([Buffer.from('x')]),
          contentType: 'image/jpeg',
          size: 1,
          range: null,
        },
      }),
    ).rejects.toThrow();
  });
});
