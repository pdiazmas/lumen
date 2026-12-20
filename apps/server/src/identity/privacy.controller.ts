import {
  ModeKeySchema,
  UpdateConsentsRequestSchema,
  UpdateModeRequestSchema,
  type Consent,
  type ModeKey,
  type ModeSettings,
  type UpdateConsentsRequest,
  type UpdateModeRequest,
} from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import { Controller, Get, Inject, Param, Put } from '@nestjs/common';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { ZodBody, ZodPipe } from '../security/validation';
import { IDENTITY } from './tokens';

/** Modos, privacidad por modo y consentimientos de la cuenta propia (NUC-09, NUC-10, NUC-23, NUC-24). */
@Controller('v1')
export class PrivacyController {
  constructor(@Inject(IDENTITY) private readonly identity: Identity) {}

  @Get('modes')
  async modes(@CurrentPrincipal() me: Principal): Promise<{ modes: ModeSettings[] }> {
    return { modes: await this.identity.modes.list(me.accountId) };
  }

  @Put('modes/:mode')
  updateMode(
    @CurrentPrincipal() me: Principal,
    @Param('mode', new ZodPipe(ModeKeySchema)) mode: ModeKey,
    @ZodBody(UpdateModeRequestSchema) body: UpdateModeRequest,
  ): Promise<ModeSettings> {
    return this.identity.modes.update(me.accountId, mode, body);
  }

  @Get('consents')
  async consents(@CurrentPrincipal() me: Principal): Promise<{ consents: Consent[] }> {
    return { consents: await this.identity.consents.current(me.accountId) };
  }

  @Put('consents')
  async decide(
    @CurrentPrincipal() me: Principal,
    @ZodBody(UpdateConsentsRequestSchema) body: UpdateConsentsRequest,
  ): Promise<{ consents: Consent[] }> {
    return { consents: await this.identity.consents.decide(me.accountId, body) };
  }
}
