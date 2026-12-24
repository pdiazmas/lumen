import { LumenError } from '@lumen/contracts';
import { createWriteStream } from 'node:fs';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

/** Lee el cuerpo entero en memoria; pasado `maxBytes`, PAYLOAD_TOO_LARGE. */
export async function readLimited(body: Readable, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of body) {
    size += (chunk as Buffer).length;
    if (size > maxBytes) throw new LumenError('PAYLOAD_TOO_LARGE');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/** Guarda el cuerpo en `path` sin pasar de `maxBytes`. */
export async function saveLimited(body: Readable, path: string, maxBytes: number): Promise<void> {
  let size = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _enc, done) {
      size += chunk.length;
      done(size > maxBytes ? new LumenError('PAYLOAD_TOO_LARGE') : null, chunk);
    },
  });
  await pipeline(body, limit, createWriteStream(path));
}
