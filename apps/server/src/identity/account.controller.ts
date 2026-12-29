import {
  ApproveRequestSchema,
  AcceptTermsRequestSchema,
  ContactChannelSchema,
  ContactStartRequestSchema,
  ContactVerifyRequestSchema,
  ConfirmationRequestSchema,
  ConfirmationStartRequestSchema,
  EnableSecondFactorRequestSchema,
  IdSchema,
  LinkApproveRequestSchema,
  LinkFindRequestSchema,
  PasskeyRegisterRequestSchema,
  SetUsernameRequestSchema,
  type AcceptTermsRequest,
  type Account,
  type AccountContactInfo,
  type Approval,
  type ApprovalStart,
  type ConfirmationRequest,
  type ConfirmationStart,
  type ContactChannel,
  type ContactStartRequest,
  type ContactVerifyRequest,
  type LinkApproveRequest,
  type OtpStartResponse,
  type Passkey,
  type Session,
} from '@lumen/contracts';
import { acceptTerms, describeAccount, type Identity } from '@lumen/identity';
import { Controller, Delete, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { z } from 'zod';
import { perHour } from '../http/routes';
import { APP_CONFIG, type AppConfig } from '../config';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { AllowClosed, AllowFrozen, RecentlyConfirmed } from '../security/decorators';
import { ZodBody, ZodPipe } from '../security/validation';
import { IDENTITY } from './tokens';

const PasskeyIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16,1024}$/);

/** Cuenta propia: nombre de usuario, dos pasos, passkeys y sesiones. Solo actúa sobre el usuario autenticado. */
@Controller('v1/account')
export class AccountController {
  constructor(
    @Inject(IDENTITY) private readonly identity: Identity,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  private async renames(accountId: string, username: string): Promise<boolean> {
    const { username: current } = await describeAccount(this.identity.ctx, accountId);
    return current !== null && current !== username;
  }

  @Get()
  @AllowFrozen()
  @AllowClosed()
  me(@CurrentPrincipal() me: Principal): Promise<Account> {
    return describeAccount(this.identity.ctx, me.accountId);
  }

  @Put('terms')
  @HttpCode(204)
  acceptTerms(
    @CurrentPrincipal() me: Principal,
    @ZodBody(AcceptTermsRequestSchema) { version }: AcceptTermsRequest,
  ): Promise<void> {
    return acceptTerms(this.identity.ctx, me.accountId, version);
  }

  @Get('username-availability/:username')
  async usernameAvailability(
    @CurrentPrincipal() me: Principal,
    @Param('username', new ZodPipe(z.string().max(64))) username: string,
  ) {
    return { available: await this.identity.usernames.isAvailable(username, me.accountId) };
  }

  @Put('username')
  @HttpCode(204)
  async setUsername(
    @CurrentPrincipal() me: Principal,
    @ZodBody(SetUsernameRequestSchema) body: z.infer<typeof SetUsernameRequestSchema>,
  ) {
    // Es la llave de la recuperación: ponerlo es libre; cambiarlo pide confirmar la identidad.
    if (this.config.confirmSensitive && (await this.renames(me.accountId, body.username)))
      await this.identity.confirmation.assertRecent(me);
    return this.identity.usernames.set(me.accountId, body, me.sessionId);
  }

  @Get('contacts')
  async contacts(@CurrentPrincipal() me: Principal): Promise<{ contacts: AccountContactInfo[] }> {
    return { contacts: await this.identity.contacts.list(me.accountId) };
  }

  /** Envía un código al correo o teléfono nuevo. Hasta comprobarlo no cambia nada. */
  @Post('contacts')
  @RecentlyConfirmed()
  @HttpCode(200)
  @Throttle(perHour(10))
  startContact(
    @ZodBody(ContactStartRequestSchema) body: ContactStartRequest,
  ): Promise<OtpStartResponse> {
    return this.identity.contacts.start(body.contact, body.language);
  }

  @Post('contacts/verify')
  @RecentlyConfirmed()
  @HttpCode(204)
  @Throttle(perHour(30))
  verifyContact(
    @CurrentPrincipal() me: Principal,
    @ZodBody(ContactVerifyRequestSchema) body: ContactVerifyRequest,
  ): Promise<void> {
    return this.identity.contacts.verify(me, body.challengeId, body.code, body.language);
  }

  @Delete('contacts/:channel')
  @RecentlyConfirmed()
  @HttpCode(204)
  removeContact(
    @CurrentPrincipal() me: Principal,
    @Param('channel', new ZodPipe(ContactChannelSchema)) channel: ContactChannel,
  ): Promise<void> {
    return this.identity.contacts.remove(me, channel);
  }

  /** Cada cambio cuesta un Argon2 de 256 MB: pocos por hora. */
  @Put('second-factor')
  @RecentlyConfirmed()
  @Throttle(perHour(10))
  @HttpCode(204)
  enableSecondFactor(
    @CurrentPrincipal() me: Principal,
    @ZodBody(EnableSecondFactorRequestSchema) body: z.infer<typeof EnableSecondFactorRequestSchema>,
  ) {
    return this.identity.secondFactor.enable(me.accountId, body, me.sessionId);
  }

  @Delete('second-factor')
  @RecentlyConfirmed()
  @HttpCode(204)
  disableSecondFactor(@CurrentPrincipal() me: Principal) {
    return this.identity.secondFactor.disable(me.accountId, me.sessionId);
  }

  @Get('passkeys')
  passkeys(@CurrentPrincipal() me: Principal): Promise<Passkey[]> {
    return this.identity.passkeys.list(me.accountId);
  }

  /** Quien añade una passkey entra con ella: se confirma aquí, y sin este reto no hay alta. */
  @Post('passkeys/options')
  @RecentlyConfirmed()
  @HttpCode(200)
  passkeyOptions(@CurrentPrincipal() me: Principal) {
    return this.identity.passkeys.registrationOptions(me.accountId);
  }

  @Post('passkeys')
  addPasskey(
    @CurrentPrincipal() me: Principal,
    @ZodBody(PasskeyRegisterRequestSchema) body: z.infer<typeof PasskeyRegisterRequestSchema>,
  ): Promise<Passkey> {
    return this.identity.passkeys.register(
      me.accountId,
      body.challengeId,
      body.name,
      body.response,
      me.sessionId,
    );
  }

  @Delete('passkeys/:id')
  @RecentlyConfirmed()
  @HttpCode(204)
  removePasskey(
    @CurrentPrincipal() me: Principal,
    @Param('id', new ZodPipe(PasskeyIdSchema)) id: string,
  ) {
    return this.identity.passkeys.remove(me.accountId, id, me.sessionId);
  }

  /** ¿Se ha confirmado la identidad hace poco? Para lo delicado que ya está en el móvil (R4A-10). */
  @Get('confirmation')
  @HttpCode(204)
  @RecentlyConfirmed()
  checkConfirmation(): void {}

  /** Envía un código al correo o al teléfono de la cuenta para confirmar una acción delicada. */
  @Post('confirmation')
  @HttpCode(200)
  @AllowFrozen()
  @AllowClosed()
  // Los que no se usan ya los limita la identidad, a cinco: confirmar varias cosas seguidas no deja
  // sin código a quien después quiere parar una recuperación (REC10-01).
  @Throttle(perHour(20))
  startConfirmation(
    @CurrentPrincipal() me: Principal,
    @ZodBody(ConfirmationStartRequestSchema) body: z.infer<typeof ConfirmationStartRequestSchema>,
  ): Promise<ConfirmationStart> {
    return this.identity.confirmation.start(me, body.language);
  }

  @Post('confirmation/verify')
  @HttpCode(204)
  @AllowFrozen()
  @AllowClosed()
  @Throttle(perHour(20))
  confirm(
    @CurrentPrincipal() me: Principal,
    @ZodBody(ConfirmationRequestSchema) body: ConfirmationRequest,
  ): Promise<void> {
    return this.identity.confirmation.confirm(me, body.challengeId, body.code);
  }

  /** En vez del código: se aprueba desde un móvil con la sesión abierta (D-290). */
  @Post('confirmation/approval')
  @HttpCode(200)
  @Throttle(perHour(20))
  askConfirmation(@CurrentPrincipal() me: Principal): Promise<ApprovalStart> {
    return this.identity.approvals.askConfirmation(me);
  }

  /** Lo que este móvil tiene por aprobar. */
  @Get('approvals')
  approvals(@CurrentPrincipal() me: Principal): Promise<Approval[]> {
    return this.identity.approvals.pending(me);
  }

  /** Qué navegador enseña ese código, para verlo antes de dejarle entrar. */
  @Post('approvals/link/find')
  @HttpCode(200)
  @Throttle(perHour(60))
  findLink(
    @CurrentPrincipal() me: Principal,
    @ZodBody(LinkFindRequestSchema) { code }: z.infer<typeof LinkFindRequestSchema>,
  ): Promise<Approval> {
    return this.identity.approvals.findLink(me, code);
  }

  @Post('approvals/link')
  @HttpCode(204)
  @Throttle(perHour(20))
  approveLink(
    @CurrentPrincipal() me: Principal,
    @ZodBody(LinkApproveRequestSchema) body: LinkApproveRequest,
  ): Promise<void> {
    return this.identity.approvals.approveLink(me, body);
  }

  @Post('approvals/:id')
  @HttpCode(204)
  approve(
    @CurrentPrincipal() me: Principal,
    @Param('id', new ZodPipe(IdSchema)) id: string,
    @ZodBody(ApproveRequestSchema) { number }: z.infer<typeof ApproveRequestSchema>,
  ): Promise<void> {
    return this.identity.approvals.decide(me, id, number);
  }

  @Delete('approvals/:id')
  @HttpCode(204)
  deny(
    @CurrentPrincipal() me: Principal,
    @Param('id', new ZodPipe(IdSchema)) id: string,
  ): Promise<void> {
    return this.identity.approvals.decide(me, id, null);
  }

  @Get('sessions')
  @AllowFrozen()
  @AllowClosed()
  sessions(@CurrentPrincipal() me: Principal): Promise<Session[]> {
    return this.identity.sessions.list(me);
  }

  @Delete('sessions')
  @HttpCode(204)
  closeOtherSessions(@CurrentPrincipal() me: Principal) {
    return this.identity.sessions.closeOthers(me);
  }

  /** También con la cuenta congelada, para poder salir; ahí solo vale la sesión propia. */
  @Delete('sessions/:id')
  @AllowFrozen()
  @AllowClosed()
  @HttpCode(204)
  closeSession(@CurrentPrincipal() me: Principal, @Param('id', new ZodPipe(IdSchema)) id: string) {
    return this.identity.sessions.close(me, id);
  }
}
