import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { PassThrough } from 'node:stream';
import { LumenError } from '@lumen/contracts';
import { isUnavailable } from '../security/errors';
import { S3BlobStore } from './s3-blobs';

const MB = 1024 * 1024;

/** Un S3 de mentira que apunta lo que le piden; `answers: false` acepta la conexión y calla. */
async function fakeS3(answers = true) {
  const calls: string[] = [];
  const server: Server = createServer((req, res) => {
    const { method, url = '' } = req;
    req.resume().on('end', () => {
      calls.push(`${method} ${url.replace(/^[^?]*\??/, '')}`);
      if (!answers) return;
      if (method === 'POST' && url.includes('uploads')) {
        res.end(
          '<InitiateMultipartUploadResult><UploadId>u1</UploadId></InitiateMultipartUploadResult>',
        );
      } else if (method === 'GET') {
        res.writeHead(404).end('<Error><Code>NoSuchKey</Code></Error>');
      } else {
        res.writeHead(method === 'DELETE' ? 204 : 200, { ETag: '"e"' }).end();
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const config = {
    endpoint: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    region: 'local',
    bucket: 'lumen',
    accessKeyId: 'clave',
    secretAccessKey: 'secreto',
  };
  const close = () => {
    server.closeAllConnections();
    server.close();
  };
  return { calls, config, close };
}

describe('almacén S3', () => {
  test('una subida cortada anula lo que ya había mandado (SEG-94)', async () => {
    const { calls, config, close } = await fakeS3();
    const body = new PassThrough();
    const put = new S3BlobStore(config).put('social/a', body, 100 * MB);
    body.write(Buffer.alloc(6 * MB));
    const cut = setInterval(() => {
      if (calls.some((call) => call.includes('partNumber=1'))) body.destroy(new Error('sin red'));
    }, 10);
    await expect(put).rejects.toThrow('sin red');
    clearInterval(cut);
    const aborted = () =>
      calls.some((call) => call.startsWith('DELETE') && call.includes('uploadId=u1'));
    while (!aborted()) await new Promise((resolve) => setTimeout(resolve, 10));
    close();
  });

  test('lo que no está es NOT_FOUND, no un fallo del servidor (SEG-99)', async () => {
    const { config, close } = await fakeS3();
    await expect(new S3BlobStore(config).get('social/a')).rejects.toEqual(
      new LumenError('NOT_FOUND'),
    );
    close();
  });

  test('si no contesta, la petición acaba y se puede repetir (ROB-07)', async () => {
    const { config, close } = await fakeS3(false);
    const store = new S3BlobStore(config, { requestTimeout: 50 });
    const error = await store.delete('social/a').catch((e: unknown) => e);
    expect(isUnavailable(error)).toBe(true);
    close();
  });
});
