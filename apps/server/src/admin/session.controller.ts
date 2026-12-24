import {
  StaffEnrollFinishSchema,
  StaffEnrollStartSchema,
  StaffInviteRequestSchema,
  StaffLoginFinishSchema,
  type StaffEnrollFinish,
  type StaffEnrollStart,
  type StaffInviteRequest,
  type StaffLoginFinish,
  type StaffLoginResult,
  type StaffSession,
  type WebAuthnChallenge,
} from '@lumen/contracts';
import type { Staff, StaffPrincipal } from '@lumen/staff';
import { Controller, Delete, Get, HttpCode, Inject, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { perHourByIp } from '../http/routes';
import { STAFF } from '../moderation/tokens';
import { Public } from '../security/decorators';
import { ZodBody } from '../security/validation';
import { CurrentStaff, RequiresStaff, StaffGuard, staffToken } from './staff.guard';

const KEY_THROTTLE = perHourByIp(30);

/** Entrada al panel con llave física, alta de llaves por invitación y cierre de sesión (SEC-21). */
@Controller('v1/admin')
@Public()
export class AdminSessionController {
  constructor(@Inject(STAFF) private readonly staff: Staff) {}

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

  /** Solo seguridad invita; el token se enseña una vez y caduca en 24 horas. */
  @Post('invites')
  @UseGuards(StaffGuard)
  @RequiresStaff('staff')
  async invite(
    @CurrentStaff() me: StaffPrincipal,
    @ZodBody(StaffInviteRequestSchema) body: StaffInviteRequest,
  ): Promise<{ invite: string }> {
    return { invite: await this.staff.keys.invite(me.member.id, body) };
  }
}
