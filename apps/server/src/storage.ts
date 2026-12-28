import type { BlobStore } from '@lumen/messaging';
import type { AppConfig } from './config';
import { DiskBlobStore } from './disk-blobs';
import { S3BlobStore } from './messaging/s3-blobs';

/**
 * Almacén de objetos S3. Sin S3 configurado solo se arranca en desarrollo, con una carpeta local
 * (lo subido no se pierde al reiniciar).
 */
export function blobStore(config: AppConfig): BlobStore {
  if (config.s3) return new S3BlobStore(config.s3);
  if (config.env !== 'development') throw new Error('Falta el almacenamiento S3.');
  return new DiskBlobStore(config.devBlobDir);
}
