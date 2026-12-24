import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  NotFound,
  S3Client,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { LumenError } from '@lumen/contracts';
import type { BlobStore, ByteRange } from '@lumen/messaging';
import { Readable, Transform } from 'node:stream';
import type { S3Config } from '../config';

/** Almacén S3 portable (RustFS en local, cualquier S3 en la nube). Solo recibe bytes cifrados. */
export class S3BlobStore implements BlobStore {
  private readonly client: S3Client;

  constructor(private readonly config: S3Config) {
    this.client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: true,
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
      params: { Bucket: this.config.bucket, Key: key, Body: body.pipe(limit) },
    });
    await upload.done();
    return size;
  }

  async get(key: string, range?: ByteRange): Promise<Readable> {
    const { Body } = await this.client.send(
      new GetObjectCommand({
        Bucket: this.config.bucket,
        Key: key,
        Range: range ? `bytes=${range.start}-${range.end}` : undefined,
      }),
    );
    if (!(Body instanceof Readable)) throw new LumenError('NOT_FOUND');
    return Body;
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.config.bucket, Key: key }));
  }
}
