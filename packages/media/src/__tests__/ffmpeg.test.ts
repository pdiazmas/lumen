import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../ffmpeg';
import { MediaUnavailableError } from '../queue';

const shell = (script: string, signal?: AbortSignal) => run('sh', ['-c', script], signal);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('ffmpeg interrumpido', () => {
  test('si lo mata el sistema, la culpa no es del archivo (REN-01)', async () => {
    await expect(shell('kill -9 $$')).rejects.toBeInstanceOf(MediaUnavailableError);
    await expect(shell('exit 1')).rejects.not.toBeInstanceOf(MediaUnavailableError);
  });

  test('se para en cuanto se va quien lo pidió (REN-02)', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'lumen-ffmpeg-'));
    const pid = async () => Number(await readFile(join(dir, 'pid'), 'utf8').catch(() => ''));
    const gone = new AbortController();
    const work = shell(`echo $$ > ${dir}/pid; exec sleep 30`, gone.signal);
    while (!(await pid())) await pause(10);
    gone.abort();
    await expect(work).rejects.toBeInstanceOf(MediaUnavailableError);
    await pause(100);
    const stopped = await pid();
    expect(() => process.kill(stopped, 0)).toThrow();
    await rm(dir, { recursive: true });
  });
});
