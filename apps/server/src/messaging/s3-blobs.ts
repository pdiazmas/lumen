import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  NoSuchKey,
  NotFound,
  S3Client,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { LumenError } from '@lumen/contracts';
import type { BlobStore, ByteRange } from '@lumen/messaging';
import { Logger } from '@nestjs/common';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { S3Config } from '../config';

const logger = new Logger('Almacén');

/** Un almacén que no contesta acaba en error; el plazo de inactividad no corta archivos grandes. */
/** De serie el SDK abre 50: con 50 descargas lentas no se podía ni borrar (SRV2-01). */
const AGENT = { keepAlive: true, maxSockets: 500 };
const TIMEOUTS = { connectionTimeout: 5_000, requestTimeout: 60_000, throwOnRequestTimeout: true };

/** Almacén S3 portable (RustFS en local, cualquier S3 en la nube). Solo recibe bytes cifrados. */
export class S3BlobStore implements BlobStore {
  private readonly client: S3Client;

  constructor(
    private readonly config: S3Config,
    timeouts: Partial<typeof TIMEOUTS> = {},
  ) {
    this.client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: true,
      requestHandler: { httpAgent: AGENT, httpsAgent: AGENT, ...TIMEOUTS, ...timeouts },
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    });
  }

  /** Crea el cubo la primera vez que el servidor arranca contra un almacén vacío. */
  async prepare(): Promise<void> {
    const bucket = { Bucket: this.config.bucket };
    try {
      await this.client.send(new HeadBucketCommand(bucket));
    } catch (error) {
      if (!(error instanceof NotFound)) throw error;
      await this.client.send(new CreateBucketCommand(bucket));
    }
  }

  /**
   * Los trozos van de uno en uno para no llenar la memoria. Si quien sube se corta, `pipeline` cierra
   * la entrada de S3 y la subida a medias se anula: no quedan trozos sueltos en el almacén.
   */
  async put(key: string, body: Readable, maxBytes: number): Promise<number> {
    let size = 0;
    const limit = new Transform({
      transform(chunk: Buffer, _enc, done) {
        size += chunk.length;
        done(size > maxBytes ? new LumenError('PAYLOAD_TOO_LARGE') : null, chunk);
      },
    });
    const upload = new Upload({
      client: this.client,
      params: { Bucket: this.config.bucket, Key: key, Body: limit },
      queueSize: 1,
    });
    await Promise.all([pipeline(body, limit), upload.done()]);
    return size;
  }

  async get(key: string, range?: ByteRange): Promise<Readable> {
    const { Body } = await this.client
      .send(
        new GetObjectCommand({
          Bucket: this.config.bucket,
          Key: key,
          Range: range ? `bytes=${range.start}-${range.end}` : undefined,
        }),
      )
      .catch((error: unknown) => {
        if (!(error instanceof NoSuchKey)) throw error;
        // Solo se pide lo que consta en la base: si no está, se ha perdido.
        logger.warn('Falta en el almacén un archivo que consta en la base');
        throw new LumenError('NOT_FOUND');
      });
    if (!(Body instanceof Readable)) throw new LumenError('NOT_FOUND');
    return Body;
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.config.bucket, Key: key }));
  }
}
