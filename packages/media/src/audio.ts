import { LumenError } from '@lumen/contracts';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { ffmpeg, inTempDir, NO_METADATA, validDuration } from './ffmpeg';
import { saveLimited } from './limits';
import { lightQueue } from './queue';

const ACCEPTED_FORMATS = ['mov', 'mp4', 'm4a', '3gp', 'webm', 'ogg', 'wav', 'mp3', 'aac'];

export interface CleanAudio {
  path: string;
  bytes: number;
  durationMs: number;
}

export interface AudioOptions {
  maxBytes: number;
  maxSeconds: number;
}

async function encode(dir: string, body: Readable, options: AudioOptions): Promise<CleanAudio> {
  const input = join(dir, 'entrada');
  const path = join(dir, 'audio.m4a');
  await saveLimited(body, input, options.maxBytes);
  // Lo que dice el archivo puede ser mentira: el tope se aplica también al recodificar, y la duración
  // que se guarda es la del resultado.
  const longest = options.maxSeconds + 0.5;
  if ((await validDuration(input, 'audio', ACCEPTED_FORMATS)) > longest)
    throw new LumenError('VALIDATION_FAILED');
  await lightQueue(() =>
    ffmpeg([
      ...['-i', input, '-map', '0:a:0', '-vn', '-ac', '1', '-c:a', 'aac', '-b:a', '64k'],
      ...['-t', String(longest)],
      ...NO_METADATA,
      ...['-movflags', '+faststart', '-y', path],
    ]),
  );
  const { size } = await stat(path);
  if (!size) throw new LumenError('VALIDATION_FAILED');
  const duration = await validDuration(path, 'audio', ACCEPTED_FORMATS);
  return { path, bytes: size, durationMs: Math.round(duration * 1000) };
}

/**
 * Recodifica un audio subido a AAC mono sin metadatos (SEC-31); `use` lo guarda antes de que se
 * borre. Lo que no es un audio válido, o dura más de `maxSeconds`, se rechaza.
 */
export const transcodeAudio = <T>(
  body: Readable,
  options: AudioOptions,
  use: (audio: CleanAudio) => Promise<T>,
): Promise<T> => inTempDir('lumen-audio-', (dir) => encode(dir, body, options), use);
