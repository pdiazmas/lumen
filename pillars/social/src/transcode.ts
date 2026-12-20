import { LumenError, VIDEO_MAX_SECONDS, type Filter } from '@lumen/contracts';
import { execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { promisify } from 'node:util';
import sharp from 'sharp';

const run = promisify(execFile);
const TIMEOUT_MS = 10 * 60_000;
const ACCEPTED_FORMATS = ['mov', 'mp4', 'm4a', '3gp', 'matroska', 'webm'];
const MAX_W = 1080;
const MAX_H = 1920;

/** Filtros de ffmpeg para vídeo (m-soc-camara). */
const VIDEO_FILTERS: Record<Filter, string | null> = {
  normal: null,
  calido: 'colorbalance=rs=0.12:gs=0.04:bs=-0.12',
  mono: 'hue=s=0',
  grano: 'noise=alls=18:allf=t',
  noche: 'eq=brightness=-0.06:saturation=0.6,colorbalance=bs=0.15',
};

/** Los mismos filtros para fotos, con sharp. */
export function photoFilter(image: sharp.Sharp, filter: Filter): sharp.Sharp {
  switch (filter) {
    case 'calido':
      return image.modulate({ saturation: 1.1 }).tint({ r: 255, g: 226, b: 196 });
    case 'mono':
      return image.grayscale();
    case 'grano':
      return image.linear(0.95, 6).sharpen({ sigma: 1.5 });
    case 'noche':
      return image.modulate({ brightness: 0.85, saturation: 0.6 }).tint({ r: 205, g: 215, b: 255 });
    default:
      return image;
  }
}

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

interface Probe {
  format?: { format_name?: string; duration?: string };
  streams?: { codec_type?: string; width?: number; height?: number }[];
}

async function saveLimited(body: Readable, path: string, maxBytes: number): Promise<void> {
  let size = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _enc, done) {
      size += chunk.length;
      done(size > maxBytes ? new LumenError('PAYLOAD_TOO_LARGE') : null, chunk);
    },
  });
  await pipeline(body, limit, createWriteStream(path));
}

async function probe(path: string): Promise<Probe> {
  const { stdout } = await run(
    'ffprobe',
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path],
    { timeout: TIMEOUT_MS },
  );
  return JSON.parse(stdout) as Probe;
}

/** Comprueba que es un vídeo de verdad y devuelve cuántos segundos hay que guardar. */
async function validLength(path: string, trim: Trim): Promise<number> {
  const info = await probe(path);
  const formats = (info.format?.format_name ?? '').split(',');
  const hasVideo = info.streams?.some((s) => s.codec_type === 'video');
  const duration = Number(info.format?.duration ?? 0);
  if (!hasVideo || !formats.some((f) => ACCEPTED_FORMATS.includes(f)) || !(duration > 0)) {
    throw new LumenError('VALIDATION_FAILED');
  }
  const end = Math.min(trim.end ?? duration, duration);
  const length = end - trim.start;
  if (length <= 0 || length > VIDEO_MAX_SECONDS) throw new LumenError('VALIDATION_FAILED');
  return length;
}

/** Recodifica en `dir`: H.264 y AAC, como máximo 1080 × 1920, recortado y con el filtro elegido. */
async function encode(dir: string, body: Readable, options: EncodeOptions): Promise<CleanVideo> {
  const input = join(dir, 'entrada');
  const output = join(dir, 'video.mp4');
  const posterPath = join(dir, 'portada.jpg');
  await saveLimited(body, input, options.maxBytes);
  const { trim, filter } = options;
  const length = await validLength(input, trim);
  const scale = `scale=w=${MAX_W}:h=${MAX_H}:force_original_aspect_ratio=decrease:force_divisible_by=2`;
  const vf = [scale, VIDEO_FILTERS[filter]].filter(Boolean).join(',');
  await run(
    'ffmpeg',
    [
      ...['-v', 'error', '-nostdin', '-ss', String(trim.start), '-i', input, '-t', String(length)],
      ...['-map', '0:v:0', '-map', '0:a:0?', '-vf', vf],
      ...['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-pix_fmt', 'yuv420p'],
      ...['-c:a', 'aac', '-b:a', '128k'],
      ...['-map_metadata', '-1', '-map_metadata:s:v', '-1', '-map_metadata:s:a', '-1'],
      ...['-map_chapters', '-1', '-movflags', '+faststart', '-y', output],
    ],
    { timeout: TIMEOUT_MS },
  );
  await run(
    'ffmpeg',
    ['-v', 'error', '-nostdin', '-i', output, '-frames:v', '1', '-q:v', '3', '-y', posterPath],
    { timeout: TIMEOUT_MS },
  );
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

interface EncodeOptions {
  maxBytes: number;
  trim: Trim;
  filter: Filter;
}

/**
 * Recodifica un vídeo subido sin ningún metadato (ni ubicación ni cámara ni fecha, SEC-31) y saca
 * su portada; `use` guarda los archivos antes de que se borren. ffmpeg se llama sin shell y con
 * los argumentos por separado. Lo que no es un vídeo válido se rechaza.
 */
export async function transcode<T>(
  body: Readable,
  options: EncodeOptions,
  use: (video: CleanVideo) => Promise<T>,
): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), 'lumen-video-'));
  try {
    const video = await encode(dir, body, options).catch((error: unknown) => {
      throw error instanceof LumenError ? error : new LumenError('VALIDATION_FAILED');
    });
    return await use(video);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
