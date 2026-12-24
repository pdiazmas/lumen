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
  const duration = await validDuration(input, 'audio', ACCEPTED_FORMATS);
  if (duration > options.maxSeconds + 0.5) throw new LumenError('VALIDATION_FAILED');
  await lightQueue(() =>
    ffmpeg([
      ...['-i', input, '-map', '0:a:0', '-vn', '-ac', '1', '-c:a', 'aac', '-b:a', '64k'],
      ...NO_METADATA,
      ...['-movflags', '+faststart', '-y', path],
    ]),
  );
  const { size } = await stat(path);
  if (!size) throw new LumenError('VALIDATION_FAILED');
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
