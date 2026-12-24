import {
  DataExportRequestSchema,
  DeleteAccountRequestSchema,
  ModeKeySchema,
  UpdateConsentsRequestSchema,
  UpdateModeRequestSchema,
  type Consent,
  type ConsentRecord,
  type DataExport,
  type DataExportRequest,
  type ModeKey,
  type ModeSettings,
  type UpdateConsentsRequest,
  type UpdateModeRequest,
} from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import { Controller, Delete, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { RecentlyConfirmed } from '../security/decorators';
import { ZodBody, ZodPipe } from '../security/validation';
import {
  ACCOUNT_EXPORTERS,
  ACCOUNT_PURGERS,
  IDENTITY,
  type AccountExporters,
  type AccountPurger,
} from './tokens';

/** Modos, privacidad por modo y consentimientos de la cuenta propia (NUC-09, NUC-10, NUC-23, NUC-24). */
@Controller('v1')
export class PrivacyController {
  constructor(
    @Inject(IDENTITY) private readonly identity: Identity,
    @Inject(ACCOUNT_PURGERS) private readonly purgers: AccountPurger[],
    /** Cada módulo aporta su parte de la copia; las de pilares que no están no aparecen. */
    @Inject(ACCOUNT_EXPORTERS) private readonly exporters: AccountExporters,
  ) {}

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

  @Get('consents/history')
  async consentHistory(@CurrentPrincipal() me: Principal): Promise<{ history: ConsentRecord[] }> {
    return { history: await this.identity.consents.history(me.accountId) };
  }

  @Post('privacy/export')
  @HttpCode(200)
  @Throttle({ default: { limit: 3, ttl: 3_600_000 } })
  async export(
    @CurrentPrincipal() me: Principal,
    @ZodBody(DataExportRequestSchema) body: DataExportRequest,
  ): Promise<DataExport> {
    const sections: DataExport['sections'] = {};
    for (const section of new Set(body.sections)) {
      if (section === 'account') {
        sections.account = {
          ...(await this.identity.privacy.exportAccount(me)),
          ...(await this.exporters.account?.(me.accountId)),
        };
      } else {
        const exporter = this.exporters[section];
        if (exporter) sections[section] = await exporter(me.accountId);
      }
    }
    return { generatedAt: new Date().toISOString(), sections };
  }

  @Delete('account')
  @RecentlyConfirmed()
  @HttpCode(204)
  @Throttle({ default: { limit: 3, ttl: 3_600_000 } })
  async deleteAccount(
    @CurrentPrincipal() me: Principal,
    @ZodBody(DeleteAccountRequestSchema) _body: { confirm: true },
  ): Promise<void> {
    // Primero los datos de los demás módulos; la cuenta, al final, para poder reintentar.
    for (const purge of this.purgers) await purge(me.accountId);
    await this.identity.privacy.deleteAccount(me.accountId);
  }
}
