import {
  FROM_REPORT_REASON,
  AckRequestSchema,
  IdSchema,
  InboxQuerySchema,
  type InboxQuery,
  RegisterDeviceRequestSchema,
  ReportRequestSchema,
  SendMessageRequestSchema,
  UploadKeysRequestSchema,
  type AccountBundles,
  type AccountDevices,
  type AckRequest,
  type IncomingEnvelope,
  type RegisterDeviceRequest,
  type SendMessageRequest,
  type UploadKeysRequest,
  type ReportRequest,
} from '@lumen/contracts';
import type { Messaging } from '@lumen/messaging';
import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Req,
  StreamableFile,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { RecentlyConfirmed } from '../security/decorators';
import { ZodBody, ZodPipe, ZodQuery } from '../security/validation';
import { MESSAGING } from './tokens';
import { ReportForwarder, reportFrom } from '../moderation/forwarder';

/** Un mensaje de grupo es una consulta y un envío por miembro: el límite general lo cortaba (ROB-04). */
const PER_MEMBER_THROTTLE = {
  default: { limit: 600, ttl: 60_000 },
  // Una oficina o una operadora comparten red: ya se cuenta por cuenta (SRV2-09).
  ip: { limit: 12_000, ttl: 60_000 },
};
const BACKUP_THROTTLE = { default: { limit: 10, ttl: 3_600_000 } };
const ATTACHMENT_UPLOAD_THROTTLE = { default: { limit: 300, ttl: 3_600_000 } };
const ATTACHMENT_DOWNLOAD_THROTTLE = { default: { limit: 1_000, ttl: 3_600_000 } };
const CALL_CREATE_THROTTLE = { default: { limit: 30, ttl: 3_600_000 } };
const CALL_JOIN_THROTTLE = { default: { limit: 120, ttl: 3_600_000 } };

/** Claves públicas, sobres cifrados y copia cifrada (MSG-01, MSG-28). El servidor no lee nada. */
/** `after`: el último sobre ya visto, para seguir por los que vienen detrás. */

@Controller('v1/messaging')
export class MessagingController {
  constructor(
    @Inject(MESSAGING) private readonly messaging: Messaging,
    private readonly reports: ReportForwarder,
  ) {}

  @Put('device')
  async register(
    @CurrentPrincipal() me: Principal,
    @ZodBody(RegisterDeviceRequestSchema) body: RegisterDeviceRequest,
  ): Promise<{ deviceId: number }> {
    return { deviceId: await this.messaging.devices.register(me, body) };
  }

  @Post('one-time-keys')
  @HttpCode(204)
  uploadKeys(
    @CurrentPrincipal() me: Principal,
    @ZodBody(UploadKeysRequestSchema) body: UploadKeysRequest,
  ) {
    return this.messaging.devices.uploadKeys(me, body);
  }

  @Get('one-time-keys')
  keyCount(@CurrentPrincipal() me: Principal) {
    return this.messaging.devices.keyCount(me);
  }

  @Get('keys/:accountId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  bundles(
    @CurrentPrincipal() me: Principal,
    @Param('accountId', new ZodPipe(IdSchema)) accountId: string,
  ): Promise<AccountBundles> {
    return this.messaging.devices.bundles(me, accountId);
  }

  /** A quién cifrar, sin gastar claves: la app lo pide en cada envío (EST-22). */
  @Get('devices/:accountId')
  @Throttle(PER_MEMBER_THROTTLE)
  devices(
    @CurrentPrincipal() me: Principal,
    @Param('accountId', new ZodPipe(IdSchema)) accountId: string,
  ): Promise<AccountDevices> {
    return this.messaging.devices.list(me, accountId);
  }

  @Throttle(PER_MEMBER_THROTTLE)
  @Post('messages')
  async send(
    @CurrentPrincipal() me: Principal,
    @ZodBody(SendMessageRequestSchema) body: SendMessageRequest,
  ): Promise<{ serverTimestamp: string }> {
    return { serverTimestamp: (await this.messaging.messages.send(me, body)).toISOString() };
  }

  @Get('messages')
  inbox(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(InboxQuerySchema) query: InboxQuery,
  ): Promise<{ envelopes: IncomingEnvelope[]; more: boolean }> {
    return this.messaging.messages.inbox(me, query.after);
  }

  /** Denunciar desde el chat (MSG-40): pocas al día por cuenta para evitar abusos. */
  @Post('reports')
  @HttpCode(201)
  @Throttle({ default: { limit: 20, ttl: 3600_000 } })
  async report(
    @CurrentPrincipal() me: Principal,
    @ZodBody(ReportRequestSchema) body: ReportRequest,
  ): Promise<{ id: string }> {
    const id = await this.messaging.reports.create(me.accountId, body);
    const { accountId } = body;
    const target = {
      origin: 'nucleo',
      target: 'mensajes',
      targetId: accountId,
      accountId,
    } as const;
    const text = body.messages.map((m) => m.text).join('\n') || null;
    await this.reports.report(
      reportFrom(me.accountId, target, FROM_REPORT_REASON[body.reason], id, text),
    );
    return { id };
  }

  /** Crea una sala de llamada o un enlace para unirse (MSG-17, MSG-18). */
  @Post('calls')
  @HttpCode(201)
  @Throttle(CALL_CREATE_THROTTLE)
  async createCall(@CurrentPrincipal() me: Principal): Promise<{ id: string }> {
    return { id: await this.messaging.calls.create(me.accountId) };
  }

  @Post('calls/:id/join')
  @HttpCode(200)
  @Throttle(CALL_JOIN_THROTTLE)
  joinCall(@CurrentPrincipal() me: Principal, @Param('id', new ZodPipe(IdSchema)) id: string) {
    return this.messaging.calls.join(id, me.accountId);
  }

  @Post('messages/ack')
  @HttpCode(204)
  ack(@CurrentPrincipal() me: Principal, @ZodBody(AckRequestSchema) body: AckRequest) {
    return this.messaging.messages.ack(me, body.ids);
  }

  @Get('backup/info')
  async backupInfo(@CurrentPrincipal() me: Principal) {
    return { backup: await this.messaging.backups.info(me.accountId) };
  }

  /** Bytes ya cifrados en el móvil, en flujo y con límite de tamaño. */
  @Put('backup')
  @HttpCode(204)
  @Throttle(BACKUP_THROTTLE)
  uploadBackup(@CurrentPrincipal() me: Principal, @Req() req: Request) {
    return this.messaging.backups.upload(me.accountId, req);
  }

  @Get('backup')
  @Throttle(BACKUP_THROTTLE)
  async downloadBackup(@CurrentPrincipal() me: Principal): Promise<StreamableFile> {
    const body = await this.messaging.backups.download(me.accountId);
    return new StreamableFile(body, { type: 'application/octet-stream' });
  }

  @Delete('backup')
  @HttpCode(204)
  @RecentlyConfirmed()
  deleteBackup(@CurrentPrincipal() me: Principal) {
    return this.messaging.backups.remove(me.accountId);
  }

  /** Adjunto ya cifrado en el móvil, en flujo y con límite de tamaño (MSG-09). */
  @Put('attachments')
  @Throttle(ATTACHMENT_UPLOAD_THROTTLE)
  async uploadAttachment(@CurrentPrincipal() me: Principal, @Req() req: Request) {
    return { id: await this.messaging.attachments.upload(me.accountId, req) };
  }

  @Get('attachments/:id')
  @Throttle(ATTACHMENT_DOWNLOAD_THROTTLE)
  async downloadAttachment(
    @CurrentPrincipal() me: Principal,
    @Param('id', new ZodPipe(IdSchema)) id: string,
  ): Promise<StreamableFile> {
    const body = await this.messaging.attachments.download(id, me.accountId);
    return new StreamableFile(body, { type: 'application/octet-stream' });
  }
}
