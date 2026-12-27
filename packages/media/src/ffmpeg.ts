import { LumenError } from '@lumen/contracts';
import { execFile, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { constants, setPriority, tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { MediaUnavailableError } from './queue';

const exec = promisify(execFile);
const TIMEOUT_MS = 10 * 60_000;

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

/**
 * Un solo hilo por paso: cada hilo de más guarda sus propios fotogramas, y con los que ve en la
 * máquina un vídeo 4K pasa de 250 MB a más de 1 GB.
 */
const singleThread = (args: string[]) => [
  ...['-filter_threads', '1'],
  ...args.slice(0, -1).flatMap((arg) => (arg === '-i' ? ['-threads', '1', arg] : [arg])),
  ...['-threads', '1', ...args.slice(-1)],
];

/** Los programas en marcha, para que ninguno sobreviva al servidor. */
const running = new Set<ChildProcess>();
process.once('exit', () => {
  for (const child of running) child.kill('SIGKILL');
});

/**
 * Se llaman sin shell, con los argumentos por separado y con la prioridad más baja, para que las
 * peticiones de los demás pasen delante. Si los mata el sistema (memoria), el plazo o `signal`, el
 * archivo no tiene la culpa: `MediaUnavailableError`. Con SIGKILL, porque lo que deja a medias se
 * tira y no hay nada que terminar con calma.
 */
export async function run(program: string, args: string[], signal?: AbortSignal): Promise<string> {
  const started = exec(program, args, { timeout: TIMEOUT_MS, killSignal: 'SIGKILL', signal });
  const { child } = started;
  running.add(child);
  try {
    if (child.pid) setPriority(child.pid, constants.priority.PRIORITY_LOW);
  } catch {
    // Ya ha terminado, o el sistema no deja: es solo una cortesía.
  }
  try {
    return (await started).stdout;
  } catch (error) {
    const { killed, signal: cause } = error as { killed?: boolean; signal?: string | null };
    throw killed || cause || signal?.aborted
      ? new MediaUnavailableError(`${program} interrumpido`)
      : error;
  } finally {
    running.delete(child);
  }
}

/** El último argumento es siempre el archivo de salida. */
export const ffmpeg = (args: string[], signal?: AbortSignal) =>
  run('ffmpeg', ['-v', 'error', '-nostdin', ...localOnly(singleThread(args))], signal);

export interface Probe {
  format?: { format_name?: string; duration?: string };
  streams?: { codec_type?: string; width?: number; height?: number }[];
}

export async function probe(path: string): Promise<Probe> {
  const output = await run('ffprobe', [
    ...['-v', 'error', '-protocol_whitelist', 'file'],
    ...['-print_format', 'json', '-show_format', '-show_streams', path],
  ]);
  return JSON.parse(output) as Probe;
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

/** Sin disco o sin archivos que abrir: le falta sitio al servidor, el archivo está bien. */
const NO_ROOM = new Set(['ENOSPC', 'EDQUOT', 'EMFILE', 'ENFILE']);

function blame(error: unknown): unknown {
  if (error instanceof LumenError || error instanceof MediaUnavailableError) return error;
  const { code } = error as NodeJS.ErrnoException;
  return NO_ROOM.has(code ?? '')
    ? new MediaUnavailableError(code)
    : new LumenError('VALIDATION_FAILED');
}

/**
 * Trabaja en una carpeta temporal que se borra al acabar. Cualquier fallo que no sea de LUMEN
 * ni de falta de recursos (archivo dañado, formato raro) se rechaza como VALIDATION_FAILED.
 */
export async function inTempDir<C, T>(
  prefix: string,
  work: (dir: string) => Promise<C>,
  use: (result: C) => Promise<T>,
): Promise<T> {
  const dir = await mkdtemp(join(tmpdir(), prefix)).catch((error: unknown) => {
    throw blame(error);
  });
  try {
    const result = await work(dir).catch((error: unknown) => {
      throw blame(error);
    });
    return await use(result);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
