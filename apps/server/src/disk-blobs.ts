import { LumenError } from '@lumen/contracts';
import type { BlobStore, ByteRange } from '@lumen/messaging';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/**
 * Almacén de objetos en una carpeta, solo para desarrollo sin S3: lo subido sigue ahí al
 * reiniciar el servidor. El nombre de cada archivo es el hash de su clave, así que ninguna
 * clave puede salirse de la carpeta.
 */
export class DiskBlobStore implements BlobStore {
  constructor(private readonly dir: string) {}

  async put(key: string, body: Readable, maxBytes: number): Promise<number> {
    await mkdir(this.dir, { recursive: true });
    const target = this.path(key);
    const partial = `${target}.parcial`;
    let size = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        size += chunk.length;
        done(size > maxBytes ? new LumenError('PAYLOAD_TOO_LARGE') : null, chunk);
      },
    });
    try {
      await pipeline(body, limit, createWriteStream(partial));
      await rename(partial, target);
      return size;
    } catch (error) {
      await rm(partial, { force: true });
      throw error;
    }
  }

  async get(key: string, range?: ByteRange): Promise<Readable> {
    const stream = createReadStream(this.path(key), range);
    await new Promise<void>((resolve, reject) => {
      stream.once('open', () => resolve());
      stream.once('error', (error: NodeJS.ErrnoException) =>
        reject(error.code === 'ENOENT' ? new LumenError('NOT_FOUND') : error),
      );
    });
    return stream;
  }

  async delete(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }

  private path(key: string): string {
    return join(this.dir, createHash('sha256').update(key).digest('hex'));
  }
}
