import { MemoryBlobStore, type BlobStore } from '@lumen/messaging';
import type { AppConfig } from './config';
import { S3BlobStore } from './messaging/s3-blobs';

/** Almacén de objetos S3. Sin S3 configurado solo se arranca en desarrollo, con uno en memoria. */
export function blobStore(config: AppConfig): BlobStore {
  if (config.s3) return new S3BlobStore(config.s3);
  if (config.env !== 'development') throw new Error('Falta el almacenamiento S3.');
  return new MemoryBlobStore();
}
