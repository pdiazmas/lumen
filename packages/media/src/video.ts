import { LumenError, VIDEO_MAX_SECONDS, type Filter } from '@lumen/contracts';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { ffmpeg, inTempDir, NO_METADATA, probe, validDuration } from './ffmpeg';
import { saveLimited } from './limits';
import { videoQueue } from './queue';

const ACCEPTED_FORMATS = ['mov', 'mp4', 'm4a', '3gp', 'matroska', 'webm'];
const MAX_WIDTH = 1080;
/** Más imágenes por segundo doblan el peso sin que se note en un móvil. */
const MAX_FPS = '30';

/** Filtros de ffmpeg para vídeo, los mismos que `photoFilter` (m-soc-camara). */
const VIDEO_FILTERS: Record<Filter, string | null> = {
  normal: null,
  calido: 'colorbalance=rs=0.12:gs=0.04:bs=-0.12',
  mono: 'hue=s=0',
  grano: 'noise=alls=18:allf=t',
  noche: 'eq=brightness=-0.06:saturation=0.6,colorbalance=bs=0.15',
};

export interface Trim {
  start: number;
  end?: number;
}

export interface CleanVideo {
  videoPath: string;
  posterPath: string;
  bytes: number;
  width: number;
  height: number;
  durationMs: number;
}

export interface VideoOptions {
  maxBytes: number;
  trim: Trim;
  filter: Filter;
  /** Ancho máximo del resultado (1080 si no se dice): con menos, hace falta menos memoria. */
  maxWidth?: number;
  /** Se cancela si quien sube el vídeo se va. */
  signal?: AbortSignal;
}

/** Comprueba que es un vídeo de verdad y devuelve cuántos segundos hay que guardar. */
async function validLength(path: string, trim: Trim): Promise<number> {
  const duration = await validDuration(path, 'video', ACCEPTED_FORMATS);
  const end = Math.min(trim.end ?? duration, duration);
  const length = end - trim.start;
  if (length <= 0 || length > VIDEO_MAX_SECONDS) throw new LumenError('VALIDATION_FAILED');
  return length;
}

/** Recodifica en `dir`: H.264 y AAC, como máximo 1080 × 1920, recortado y con el filtro elegido. */
async function encode(dir: string, input: string, options: VideoOptions): Promise<CleanVideo> {
  const output = join(dir, 'video.mp4');
  const posterPath = join(dir, 'portada.jpg');
  const { trim, filter, signal, maxWidth = MAX_WIDTH } = options;
  signal?.throwIfAborted();
  const length = await validLength(input, trim);
  const scale = `scale=w=${maxWidth}:h=${Math.round((maxWidth * 16) / 9)}:force_original_aspect_ratio=decrease:force_divisible_by=2`;
  const vf = [scale, VIDEO_FILTERS[filter]].filter(Boolean).join(',');
  await ffmpeg(
    [
      ...['-ss', String(trim.start), '-i', input, '-t', String(length)],
      ...['-map', '0:v:0', '-map', '0:a:0?', '-vf', vf],
      ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p'],
      ...['-fpsmax', MAX_FPS],
      ...['-c:a', 'aac', '-b:a', '128k'],
      ...NO_METADATA,
      ...['-movflags', '+faststart', '-y', output],
    ],
    signal,
  );
  await ffmpeg(['-i', output, '-frames:v', '1', '-q:v', '3', '-y', posterPath], signal);
  const out = await probe(output);
  const stream = out.streams?.find((s) => s.codec_type === 'video');
  const { size } = await stat(output);
  if (!size || !stream?.width || !stream.height) throw new LumenError('VALIDATION_FAILED');
  return {
    videoPath: output,
    posterPath,
    bytes: size,
    width: stream.width,
    height: stream.height,
    durationMs: Math.round(Number(out.format?.duration ?? length) * 1000),
  };
}

/**
 * Recodifica un vídeo subido sin ningún metadato (SEC-31) y saca su portada; `use` guarda los
 * archivos antes de que se borren. Lo que no es un vídeo válido se rechaza.
 */
export const transcodeVideo = <T>(
  body: Readable,
  options: VideoOptions,
  use: (video: CleanVideo) => Promise<T>,
): Promise<T> =>
  inTempDir(
    'lumen-video-',
    async (dir) => {
      const input = join(dir, 'entrada');
      await saveLimited(body, input, options.maxBytes);
      return videoQueue(() => encode(dir, input, options));
    },
    use,
  );
