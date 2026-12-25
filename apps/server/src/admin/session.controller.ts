import {
  LumenError,
  StaffEnrollFinishSchema,
  StaffEnrollStartSchema,
  StaffInviteRequestSchema,
  StaffKeyRemoveSchema,
  StaffLoginFinishSchema,
  StaffOwnAccountSchema,
  type StaffEnrollFinish,
  type StaffEnrollStart,
  type StaffInviteCreated,
  type StaffInviteRequest,
  type StaffLoginFinish,
  type StaffKey,
  type StaffKeyRemove,
  type StaffLoginResult,
  type StaffOwnAccount,
  type StaffSession,
  type StaffTeam,
  type WebAuthnChallenge,
} from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import type { Staff, StaffPrincipal } from '@lumen/staff';
import { Controller, Delete, Get, HttpCode, Inject, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { IdParam, perHourByIp } from '../http/routes';
import { IDENTITY } from '../identity/tokens';
import { STAFF } from '../moderation/tokens';
import { Public } from '../security/decorators';
import { ZodBody } from '../security/validation';
import { CurrentStaff, RequiresStaff, StaffGuard, staffToken } from './staff.guard';

const KEY_THROTTLE = perHourByIp(30);

/** Entrada al panel con llave física, alta de llaves por invitación y cierre de sesión (SEC-21). */
@Controller('v1/admin')
@Public()
export class AdminSessionController {
  constructor(
    @Inject(STAFF) private readonly staff: Staff,
    @Inject(IDENTITY) private readonly identity: Identity,
  ) {}

  @Post('session/options')
  @HttpCode(200)
  @Throttle(KEY_THROTTLE)
  loginOptions(): Promise<WebAuthnChallenge> {
    return this.staff.keys.loginOptions();
  }

  @Post('session')
  @Throttle(KEY_THROTTLE)
  async login(@ZodBody(StaffLoginFinishSchema) body: StaffLoginFinish): Promise<StaffLoginResult> {
    const memberId = await this.staff.keys.verifyLogin(body.challengeId, body.response);
    return this.staff.sessions.open(memberId);
  }

  @Get('session')
  @UseGuards(StaffGuard)
  session(@CurrentStaff() me: StaffPrincipal): StaffSession {
    return { member: me.member, expiresAt: me.expiresAt.toISOString() };
  }

  @Delete('session')
  @HttpCode(204)
  @UseGuards(StaffGuard)
  logout(@Req() req: Request): Promise<void> {
    return this.staff.sessions.close(staffToken(req));
  }

  @Post('enroll/options')
  @HttpCode(200)
  @Throttle(KEY_THROTTLE)
  enrollOptions(
    @ZodBody(StaffEnrollStartSchema) body: StaffEnrollStart,
  ): Promise<WebAuthnChallenge> {
    return this.staff.keys.enrollOptions(body.invite);
  }

  @Post('enroll')
  @HttpCode(204)
  @Throttle(KEY_THROTTLE)
  async enroll(@ZodBody(StaffEnrollFinishSchema) body: StaffEnrollFinish): Promise<void> {
    await this.staff.keys.enroll(body.invite, body.challengeId, body.response);
  }

  /** Las llaves propias: quien pierde la única se queda fuera (PER-13). */
  @Get('keys')
  @UseGuards(StaffGuard)
  keys(@CurrentStaff() me: StaffPrincipal): Promise<StaffKey[]> {
    return this.staff.keys.list(me.member.id);
  }

  /** Permiso para registrar otra llave, tocando una que ya se tiene. */
  @Post('keys')
  @UseGuards(StaffGuard)
  @Throttle(KEY_THROTTLE)
  addKey(
    @CurrentStaff() me: StaffPrincipal,
    @ZodBody(StaffLoginFinishSchema) body: StaffLoginFinish,
  ): Promise<StaffInviteCreated> {
    return this.staff.keys.addOwn(me.member.id, body.challengeId, body.response);
  }

  @Post('keys/removal')
  @HttpCode(204)
  @UseGuards(StaffGuard)
  @Throttle(KEY_THROTTLE)
  removeKey(
    @CurrentStaff() me: StaffPrincipal,
    @Req() req: Request,
    @ZodBody(StaffKeyRemoveSchema) { id, ...touch }: StaffKeyRemove,
  ): Promise<void> {
    return this.staff.keys.removeOwn(me.member.id, id, { ...touch, token: staffToken(req) });
  }

  /** Solo seguridad invita; el token se enseña una vez y caduca en 24 horas. */
  @Post('invites')
  @UseGuards(StaffGuard)
  @RequiresStaff('staff')
  async invite(
    @CurrentStaff() me: StaffPrincipal,
    @ZodBody(StaffInviteRequestSchema) body: StaffInviteRequest,
  ): Promise<StaffInviteCreated> {
    return this.staff.keys.inviteWithApproval(me.member.id, body);
  }

  /** El personal y las invitaciones por usar (SEG-52). */
  @Get('staff')
  @UseGuards(StaffGuard)
  @RequiresStaff('staff')
  async team(@CurrentStaff() me: StaffPrincipal): Promise<StaffTeam> {
    const [members, invites] = await Promise.all([
      this.staff.team.list(),
      this.staff.keys.pendingInvites(me.member.id),
    ]);
    return { members, invites };
  }

  /** Una invitación la aprueba otra persona de seguridad, nunca quien la creó. */
  @Post('invites/:id/approve')
  @HttpCode(204)
  @UseGuards(StaffGuard)
  @RequiresStaff('staff')
  approveInvite(@CurrentStaff() me: StaffPrincipal, @IdParam('id') id: string): Promise<void> {
    return this.staff.keys.approveInvite(me.member.id, id);
  }

  /** Deja sin valor un código perdido o que sobra. */
  @Post('invites/:id/cancel')
  @HttpCode(204)
  @UseGuards(StaffGuard)
  @RequiresStaff('staff')
  cancelInvite(@CurrentStaff() me: StaffPrincipal, @IdParam('id') id: string): Promise<void> {
    return this.staff.keys.cancelInvite(me.member.id, id);
  }

  /** La cuenta de LUMEN de un miembro, para que no decida nada sobre ella (PER-14). */
  @Post('staff/:id/account')
  @HttpCode(204)
  @UseGuards(StaffGuard)
  @RequiresStaff('staff')
  async ownAccount(
    @CurrentStaff() me: StaffPrincipal,
    @IdParam('id') id: string,
    @ZodBody(StaffOwnAccountSchema) { username }: StaffOwnAccount,
  ): Promise<void> {
    // En la vista del personal: la cuenta puede estar restringida o cerrada.
    const found = username ? await this.identity.staff.search(username, 'todos') : [];
    const account = found.find((a) => a.username === username);
    if (username && !account) throw new LumenError('NOT_FOUND');
    await this.staff.team.setOwnAccount(me.member.id, id, account?.id ?? null);
  }

  /** Baja de un miembro: no vuelve a entrar y se le cierran las sesiones. */
  @Post('staff/:id/disable')
  @HttpCode(204)
  @UseGuards(StaffGuard)
  @RequiresStaff('staff')
  disable(@CurrentStaff() me: StaffPrincipal, @IdParam('id') id: string): Promise<void> {
    return this.staff.team.disable(me.member.id, id);
  }
}
