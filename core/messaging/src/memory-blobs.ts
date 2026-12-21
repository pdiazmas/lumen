import { LumenError } from '@lumen/contracts';
import { Readable } from 'node:stream';
import type { BlobStore, ByteRange } from './context';

/** Almacén de objetos en memoria para pruebas y desarrollo sin S3. */
export class MemoryBlobStore implements BlobStore {
  readonly objects = new Map<string, Buffer>();

  async put(key: string, body: Readable, maxBytes: number): Promise<number> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of body) {
      size += (chunk as Buffer).length;
      if (size > maxBytes) throw new LumenError('PAYLOAD_TOO_LARGE');
      chunks.push(chunk as Buffer);
    }
    this.objects.set(key, Buffer.concat(chunks));
    return size;
  }

  async get(key: string, range?: ByteRange): Promise<Readable> {
    const object = this.objects.get(key);
    if (!object) throw new LumenError('NOT_FOUND');
    return Readable.from([range ? object.subarray(range.start, range.end + 1) : object]);
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }
}
