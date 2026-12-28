import { LumenError } from '@lumen/contracts';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';
import { transcodeAudio } from '../index';

const exec = promisify(execFile);
const OPTIONS = { maxBytes: 5 * 1024 * 1024, maxSeconds: 30 };

/** Tono sintético con autor y ubicación en sus metadatos. */
async function syntheticAudio(seconds: number): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'lumen-prueba-'));
  const path = join(dir, 'voz.m4a');
  try {
    await exec('ffmpeg', [
      ...['-v', 'error', '-f', 'lavfi', '-i', `sine=frequency=330:duration=${seconds}`],
      ...['-metadata', 'artist=Marta Soler', '-metadata', 'location=+41.6176+000.6200/'],
      ...['-c:a', 'aac', '-y', path],
    ]);
    return await readFile(path);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Etiquetas de formato que ffprobe ve en el resultado. */
const tags = async (data: Buffer) => {
  const dir = await mkdtemp(join(tmpdir(), 'lumen-prueba-'));
  const path = join(dir, 'salida.m4a');
  try {
    await writeFile(path, data);
    const { stdout } = await exec('ffprobe', ['-v', 'error', '-show_format', '-of', 'json', path]);
    return JSON.stringify((JSON.parse(stdout) as { format: { tags?: object } }).format.tags ?? {});
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
};

describe('transcodeAudio', () => {
  it('recodifica a AAC sin metadatos y da la duración', async () => {
    const input = await syntheticAudio(3);
    const out = await transcodeAudio(Readable.from([input]), OPTIONS, async (audio) => ({
      ...audio,
      data: await readFile(audio.path),
    }));
    expect(out.durationMs).toBeGreaterThan(2500);
    expect(out.durationMs).toBeLessThan(3500);
    const found = await tags(out.data);
    expect(found).not.toContain('Marta');
    expect(found).not.toContain('41.6176');
  });

  it('rechaza lo que dura demasiado y lo que no es audio', async () => {
    const long = await syntheticAudio(32);
    await expect(transcodeAudio(Readable.from([long]), OPTIONS, async () => null)).rejects.toEqual(
      new LumenError('VALIDATION_FAILED'),
    );
    await expect(
      transcodeAudio(Readable.from([Buffer.from('no soy un audio')]), OPTIONS, async () => null),
    ).rejects.toEqual(new LumenError('VALIDATION_FAILED'));
  });

  it('corta lo que pasa del tamaño máximo', async () => {
    const input = await syntheticAudio(3);
    await expect(
      transcodeAudio(Readable.from([input]), { ...OPTIONS, maxBytes: 100 }, async () => null),
    ).rejects.toEqual(new LumenError('PAYLOAD_TOO_LARGE'));
  });
});
