import { LumenError } from '@lumen/contracts';
import { execFile } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const TIMEOUT_MS = 5 * 60_000;
/** Recodificar gasta toda la CPU que se le dé: pocas a la vez, y el resto espera su turno. */
const PARALLEL = 2;
const THREADS = '2';

const waiting: (() => void)[] = [];
let running = 0;

async function inTurn<T>(work: () => Promise<T>): Promise<T> {
  if (running >= PARALLEL) await new Promise<void>((resolve) => waiting.push(resolve));
  else running++;
  try {
    return await work();
  } finally {
    const next = waiting.shift();
    // El turno pasa tal cual a quien espera; si no hay nadie, queda libre.
    if (next) next();
    else running--;
  }
}

/** Quita al resultado cualquier metadato del original: ubicación, aparato, fecha (SEC-31). */
export const NO_METADATA = [
  ...['-map_metadata', '-1', '-map_metadata:s:v', '-1', '-map_metadata:s:a', '-1'],
  ...['-map_chapters', '-1'],
];

/**
 * Cada entrada se lee solo del disco (SEG-53): un archivo que apunte a una dirección de red o a
 * otro archivo no hace que ffmpeg vaya a buscarlo.
 */
const localOnly = (args: string[]) =>
  args.flatMap((arg) => (arg === '-i' ? ['-protocol_whitelist', 'file', '-i'] : [arg]));

/** ffmpeg y ffprobe se llaman sin shell y con los argumentos por separado. */
export const ffmpeg = (args: string[]) =>
  inTurn(() =>
    exec('ffmpeg', ['-v', 'error', '-nostdin', '-threads', THREADS, ...localOnly(args)], {
      timeout: TIMEOUT_MS,
    }),
  );

export interface Probe {
  format?: { format_name?: string; duration?: string };
  streams?: { codec_type?: string; width?: number; height?: number }[];
}

export async function probe(path: string): Promise<Probe> {
  const { stdout } = await exec(
    'ffprobe',
    [
      ...['-v', 'error', '-protocol_whitelist', 'file'],
      ...['-print_format', 'json', '-show_format', '-show_streams', path],
    ],
    { timeout: TIMEOUT_MS },
  );
  return JSON.parse(stdout) as Probe;
}

/** Duración en segundos si el archivo es de un formato aceptado y tiene una pista `kind`. */
export async function validDuration(
  path: string,
  kind: 'video' | 'audio',
  formats: string[],
): Promise<number> {
  const info = await probe(path);
  const names = (info.format?.format_name ?? '').split(',');
  const hasTrack = info.streams?.some((s) => s.codec_type === kind);
  const duration = Number(info.format?.duration ?? 0);
  if (!hasTrack || !names.some((f) => formats.includes(f)) || !(duration > 0)) {
    throw new LumenError('VALIDATION_FAILED');
  }
  return duration;
}

/**
 * Trabaja en una carpeta temporal que se borra al acabar. Cualquier fallo que no sea de LUMEN
 * (archivo dañado, formato raro) se rechaza como VALIDATION_FAILED.
 */
export async function inTempDir<C, T>(
  prefix: string,
  work: (dir: string) => Promise<C>,
  use: (result: C) => Promise<T>,
): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  try {
    const result = await work(dir).catch((error: unknown) => {
      throw error instanceof LumenError ? error : new LumenError('VALIDATION_FAILED');
    });
    return await use(result);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
