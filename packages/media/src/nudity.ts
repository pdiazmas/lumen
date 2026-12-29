import {
  type Classification,
  type MediaClassifier,
  MAX_PHOTO_BYTES,
  MAX_VIDEO_BYTES,
  type OpenedMedia,
} from '@lumen/contracts';
import { fork } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { constants, setPriority } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import sharp from 'sharp';
import { ffmpeg, inTempDir, probe } from './ffmpeg';
import { readLimited, saveLimited } from './limits';
import { videoQueue } from './queue';

/** Lado de las imágenes que entiende el modelo (`model/README.md`). */
const SIDE = 224;
const FRAME_BYTES = SIDE * SIDE * 3;
/** Fotogramas que se miran de un vídeo, repartidos por igual. */
const FRAMES = 12;
const TIMEOUT_MS = 2 * 60_000;
/** Las probabilidades del modelo, en su orden. */
type Scores = [drawing: number, hentai: number, neutral: number, porn: number, sexy: number];

async function photoPixels(body: Readable): Promise<Buffer[]> {
  const photo = await readLimited(body, MAX_PHOTO_BYTES);
  return [
    await sharp(photo)
      .resize(SIDE, SIDE, { fit: 'fill' })
      .toColourspace('srgb')
      .removeAlpha()
      .raw()
      .toBuffer(),
  ];
}

const videoPixels = (body: Readable): Promise<Buffer[]> =>
  inTempDir(
    'lumen-revision-',
    async (dir) => {
      const input = join(dir, 'video.mp4');
      const output = join(dir, 'imagenes.rgb');
      await saveLimited(body, input, MAX_VIDEO_BYTES);
      const seconds = Number((await probe(input)).format?.duration ?? 0) || 1;
      await ffmpeg([
        ...['-i', input, '-an', '-vf', `fps=${FRAMES / seconds},scale=${SIDE}:${SIDE}`],
        ...['-frames:v', `${FRAMES}`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-y', output],
      ]);
      return readFile(output);
    },
    async (raw) =>
      Array.from({ length: Math.floor(raw.length / FRAME_BYTES) }, (_, i) =>
        raw.subarray(i * FRAME_BYTES, (i + 1) * FRAME_BYTES),
      ),
  );

const PIXELS: Record<string, (body: Readable) => Promise<Buffer[]>> = {
  'image/jpeg': photoPixels,
  'video/mp4': videoPixels,
};

/**
 * El modelo va en un proceso aparte (`model/judge.js`): no para las peticiones de los demás y al
 * acabar devuelve toda su memoria. Con la prioridad más baja, como ffmpeg.
 */
async function scoresOf(images: Buffer[]): Promise<Scores[]> {
  const judge = fork(join(__dirname, '../model/judge.js'), {
    ...{
      serialization: 'advanced',
      execArgv: [],
      env: {},
      timeout: TIMEOUT_MS,
      killSignal: 'SIGKILL',
    },
  });
  try {
    if (judge.pid) setPriority(judge.pid, constants.priority.PRIORITY_LOW);
  } catch {
    // Ya ha terminado, o el sistema no deja: es solo una cortesía.
  }
  try {
    return await new Promise<Scores[]>((resolve, reject) => {
      judge.once('message', (scores) => resolve(scores as Scores[])).once('error', reject);
      judge.once('exit', () => reject(new Error('El modelo se ha parado')));
      judge.send(images);
    });
  } finally {
    judge.kill('SIGKILL');
  }
}

/**
 * Reconoce desnudos en fotos y vídeos dentro del propio servidor: ninguna imagen sale a otra
 * empresa (TRV-07). Se equivoca, así que solo señala: decide una persona.
 */
export class NudityClassifier implements MediaClassifier {
  /**
   * `null` si no es una foto ni un vídeo. De un vídeo cuenta su peor imagen. Va en la cola de los
   * vídeos y suelta el modelo al acabar: con sus 150 MB, junto a ffmpeg no cabe en 512 MB (PEQ-01).
   */
  async classifyMedia({ contentType, stream }: OpenedMedia): Promise<Classification | null> {
    const pixelsOf = PIXELS[contentType];
    if (!pixelsOf) {
      stream.destroy();
      return null;
    }
    return videoQueue(async () => {
      const scores = await scoresOf(await pixelsOf(stream));
      return {
        reasons: ['sexual'],
        score: Math.max(0, ...scores.map(([, hentai, , porn]) => hentai + porn)),
      };
    });
  }
}
