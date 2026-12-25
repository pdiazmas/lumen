import type { ByteRange } from '@lumen/contracts';
import type { OpenedMedia } from '@lumen/media';
import { StreamableFile } from '@nestjs/common';
import type { Request, Response } from 'express';

/** Fotos, vídeos y audios se guardan un día en la caché del propio dispositivo. */
export const MEDIA_CACHE = 'private, max-age=86400';

/** `Range: bytes=inicio-fin` (un solo trozo); cualquier otra cosa se ignora y se sirve entero. */
export function parseRange(header: string | undefined): ByteRange | undefined {
  const match = /^bytes=(\d{1,15})-(\d{0,15})$/.exec(header ?? '');
  if (!match) return undefined;
  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : Number.MAX_SAFE_INTEGER;
  return end >= start ? { start, end } : undefined;
}

/** Avisa cuando quien pide se va sin esperar la respuesta, para dejar de trabajar en balde. */
export function disconnection(req: Request): AbortSignal {
  const gone = new AbortController();
  const { res } = req;
  res?.once('close', () => {
    if (!res.writableFinished) gone.abort();
  });
  return gone.signal;
}

/** Envía el archivo entero o el trozo pedido (206), para poder avanzar sin bajarlo todo. */
export function sendMedia(media: OpenedMedia, res: Response): StreamableFile {
  if (media.range) {
    res.status(206);
    res.setHeader('Content-Range', `bytes ${media.range.start}-${media.range.end}/${media.size}`);
  }
  const length = media.range ? media.range.end - media.range.start + 1 : media.size;
  return new StreamableFile(media.stream, { type: media.contentType, length: length || undefined });
}
