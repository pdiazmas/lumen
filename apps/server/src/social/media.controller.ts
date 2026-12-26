import {
  MediaPosterQuerySchema,
  PhotoUploadQuerySchema,
  VideoDetailsSchema,
  VideoUploadQuerySchema,
  type Media,
  type MediaPosterQuery,
  type PhotoUploadQuery,
  type VideoDetails,
  type VideoUploadQuery,
} from '@lumen/contracts';
import type { Social } from '@lumen/social';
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
import { disconnection, MEDIA_CACHE, parseRange, sendMedia } from '../http/media';
import { FileUpload } from '../security/throttling';
import { IdParam, perHour } from '../http/routes';
import { SOCIAL } from './tokens';

/** Subir fotos cuesta CPU (se vuelven a codificar): 120 por hora. Un vídeo cuesta mucho más. */
const UPLOAD_THROTTLE = perHour(120);
const VIDEO_THROTTLE = perHour(20);
const MEDIA_THROTTLE = perHour(5000);

/** Fotos y vídeos de Social: subida con limpieza de metadatos y descarga con sesión (SEC-31). */
@Controller('v1/social/media')
@PillarRoute('social')
export class SocialMediaController {
  constructor(@Inject(SOCIAL) private readonly social: Social) {}

  /** Foto en bruto: el servidor aplica el filtro, la limpia y la vuelve a codificar. */
  @Put()
  @FileUpload()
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
  @FileUpload()
  @Throttle(VIDEO_THROTTLE)
  uploadVideo(
    @CurrentPrincipal() me: Principal,
    @Req() req: Request,
    @ZodQuery(VideoUploadQuerySchema) query: VideoUploadQuery,
  ): Promise<Media> {
    return this.social.media.uploadVideo(me.accountId, req, query, disconnection(req));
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
  @Header('Cache-Control', MEDIA_CACHE)
  @Header('Accept-Ranges', 'bytes')
  async open(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @Headers('range') range: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return sendMedia(await this.social.media.open(me.accountId, id, parseRange(range)), res);
  }

  @Get(':id/poster')
  @Throttle(MEDIA_THROTTLE)
  @Header('Cache-Control', MEDIA_CACHE)
  async poster(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodQuery(MediaPosterQuerySchema) query: MediaPosterQuery,
  ) {
    const full = query.tamano === 'completa';
    return new StreamableFile(await this.social.media.poster(me.accountId, id, full), {
      type: 'image/jpeg',
    });
  }
}
