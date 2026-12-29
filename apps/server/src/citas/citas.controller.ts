import {
  DatingConsentSchema,
  DatingPreferencesSchema,
  DatingProfileInputSchema,
  type DatingConsent,
  type DatingMedia,
  type DatingPreferences,
  type DatingProfile,
  type DatingProfileInput,
  type DatingStatus,
} from '@lumen/contracts';
import type { Citas } from '@lumen/citas';
import { Delete, Get, Header, Headers, HttpCode, Inject, Put, Req, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { LaterFields } from '../http/later-fields';
import { MEDIA_CACHE, parseRange, sendMedia } from '../http/media';
import { FileUpload } from '../security/throttling';
import { IdParam, perHour } from '../http/routes';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { AllowUnverified, WhilePaused } from '../security/decorators';
import { ZodBody } from '../security/validation';
import { datingProfile, ReportForwarder } from '../moderation/forwarder';
import { CitasEndpoints, CitasRoutes } from './routes';
import { CITAS } from './tokens';
import { ProfileReads } from '../security/throttling';

/** Las fotos y los audios se vuelven a codificar: cuestan CPU. */
const PHOTO_THROTTLE = perHour(120);
const VOICE_THROTTLE = perHour(60);
const PROFILE_THROTTLE = perHour(120);
/** Cambiando la edad y el género una y otra vez, Descubrir enseñaría a todo el mundo. */
const PREFERENCES_THROTTLE = perHour(30);
const MEDIA_THROTTLE = perHour(5000);

/** Perfil de Citas, preferencias y sus fotos y notas de voz (CIT-01, CIT-02, CIT-03, CIT-34). */
@CitasRoutes()
export class CitasController extends CitasEndpoints {
  constructor(
    @Inject(CITAS) citas: Citas,
    private readonly reports: ReportForwarder,
  ) {
    super(citas);
  }

  @AllowUnverified()
  @LaterFields(
    'removed',
    'removedBefore',
    'located',
    'ownPlan',
    'restricted',
    'former',
    'consentPending',
  )
  @Get('status')
  status(@CurrentPrincipal() me: Principal): Promise<DatingStatus> {
    return this.citas.profiles.enter(me.accountId);
  }

  @AllowUnverified()
  @Put('consent')
  @HttpCode(204)
  consent(
    @CurrentPrincipal() me: Principal,
    @ZodBody(DatingConsentSchema) body: DatingConsent,
  ): Promise<void> {
    return this.citas.profiles.consent(me.accountId, body);
  }

  @AllowUnverified()
  @Put('profile')
  @Throttle(PROFILE_THROTTLE)
  async save(
    @CurrentPrincipal() me: Principal,
    @ZodBody(DatingProfileInputSchema) body: DatingProfileInput,
  ): Promise<DatingProfile> {
    const profile = await this.citas.profiles.save(me.accountId, body);
    const { job, city, opener, answers } = profile;
    const texts = [job, city, opener, ...answers.map((a) => a.text)];
    const text = texts.filter(Boolean).join('\n');
    if (await this.reports.screen(datingProfile(me.accountId), text))
      await this.citas.flag(me.accountId, 'perfil', text);
    await this.reports.screenMedia(datingProfile(me.accountId));
    return profile;
  }

  @AllowUnverified()
  @WhilePaused()
  @Delete('profile')
  @HttpCode(204)
  async remove(@CurrentPrincipal() me: Principal): Promise<void> {
    await this.citas.profiles.remove(me.accountId);
  }

  @ProfileReads()
  @Get('profiles/:accountId')
  profile(
    @CurrentPrincipal() me: Principal,
    @IdParam('accountId') accountId: string,
  ): Promise<DatingProfile> {
    return this.citas.profiles.view(me.accountId, accountId);
  }

  @Put('preferences')
  @Throttle(PREFERENCES_THROTTLE)
  preferences(
    @CurrentPrincipal() me: Principal,
    @ZodBody(DatingPreferencesSchema) body: DatingPreferences,
  ): Promise<DatingPreferences> {
    return this.citas.setPreferences(me.accountId, body);
  }

  /** Foto en bruto: el servidor la limpia y la vuelve a codificar (SEC-31). */
  @Put('media/photo')
  @FileUpload()
  @Throttle(PHOTO_THROTTLE)
  uploadPhoto(@CurrentPrincipal() me: Principal, @Req() req: Request): Promise<DatingMedia> {
    return this.citas.media.uploadPhoto(me.accountId, req);
  }

  /** Nota de voz de una respuesta: medio minuto como máximo, sin metadatos. */
  @Put('media/voice')
  @FileUpload()
  @Throttle(VOICE_THROTTLE)
  uploadVoice(@CurrentPrincipal() me: Principal, @Req() req: Request): Promise<DatingMedia> {
    return this.citas.media.uploadVoice(me.accountId, req);
  }

  @Get('media/:id')
  @Throttle(MEDIA_THROTTLE)
  @Header('Cache-Control', MEDIA_CACHE)
  @Header('Accept-Ranges', 'bytes')
  async media(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @Headers('range') range: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    return sendMedia(await this.citas.openMedia(me.accountId, id, parseRange(range)), res);
  }
}
