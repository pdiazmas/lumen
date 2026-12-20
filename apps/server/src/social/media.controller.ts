import {
  PhotoUploadQuerySchema,
  VideoDetailsSchema,
  VideoUploadQuerySchema,
  type Media,
  type PhotoUploadQuery,
  type VideoDetails,
  type VideoUploadQuery,
} from '@lumen/contracts';
import type { ByteRange, Social } from '@lumen/social';
import {
  Controller,
  Get,
  Header,
  Headers,
  Inject,
  Put,
  Req,
  Res,
  StreamableFile,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { PillarRoute } from '../security/decorators';
import { ZodBody, ZodQuery } from '../security/validation';
import { IdParam, perHour } from './routes';
import { SOCIAL } from './tokens';

/** Subir fotos cuesta CPU (se vuelven a codificar): 120 por hora. Un vídeo cuesta mucho más. */
const UPLOAD_THROTTLE = perHour(120);
const VIDEO_THROTTLE = perHour(20);
const MEDIA_THROTTLE = perHour(5000);
const CACHE = 'private, max-age=86400';

/** `Range: bytes=inicio-fin` (un solo trozo); cualquier otra cosa se ignora y se sirve entero. */
export function parseRange(header: string | undefined): ByteRange | undefined {
  const match = /^bytes=(\d{1,15})-(\d{0,15})$/.exec(header ?? '');
  if (!match) return undefined;
  const start = Number(match[1]);
  const end = match[2] ? Number(match[2]) : Number.MAX_SAFE_INTEGER;
  return end >= start ? { start, end } : undefined;
}

/** Fotos y vídeos de Social: subida con limpieza de metadatos y descarga con sesión (SEC-31). */
@Controller('v1/social/media')
@PillarRoute('social')
export class SocialMediaController {
  constructor(@Inject(SOCIAL) private readonly social: Social) {}

  /** Foto en bruto: el servidor aplica el filtro, la limpia y la vuelve a codificar. */
  @Put()
  @Throttle(UPLOAD_THROTTLE)
  upload(
    @CurrentPrincipal() me: Principal,
    @Req() req: Request,
    @ZodQuery(PhotoUploadQuerySchema) query: PhotoUploadQuery,
  ): Promise<Media> {
    return this.social.media.upload(me.accountId, req, query.filtro);
  }

  /** Vídeo en bruto: recorte, filtro y recodificación sin metadatos (SOC-05, SOC-06). */
  @Put('video')
  @Throttle(VIDEO_THROTTLE)
  uploadVideo(
    @CurrentPrincipal() me: Principal,
    @Req() req: Request,
    @ZodQuery(VideoUploadQuerySchema) query: VideoUploadQuery,
  ): Promise<Media> {
    return this.social.media.uploadVideo(me.accountId, req, query);
  }

  @Put(':id/details')
  @Throttle(UPLOAD_THROTTLE)
  details(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(VideoDetailsSchema) body: VideoDetails,
  ): Promise<Media> {
    return this.social.media.setDetails(me.accountId, id, body);
  }

  @Get(':id')
  @Throttle(MEDIA_THROTTLE)
  @Header('Cache-Control', CACHE)
  @Header('Accept-Ranges', 'bytes')
  async open(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @Headers('range') range: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const media = await this.social.media.open(me.accountId, id, parseRange(range));
    if (media.range) {
      res.status(206);
      res.setHeader('Content-Range', `bytes ${media.range.start}-${media.range.end}/${media.size}`);
    }
    const length = media.range ? media.range.end - media.range.start + 1 : media.size;
    return new StreamableFile(media.stream, {
      type: media.contentType,
      length: length || undefined,
    });
  }

  @Get(':id/poster')
  @Throttle(MEDIA_THROTTLE)
  @Header('Cache-Control', CACHE)
  async poster(@CurrentPrincipal() me: Principal, @IdParam('id') id: string) {
    return new StreamableFile(await this.social.media.poster(me.accountId, id), {
      type: 'image/jpeg',
    });
  }
}
