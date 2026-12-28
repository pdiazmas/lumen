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
import { modeChange, type Identity } from '@lumen/identity';
import { Controller, Delete, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { AllowClosed, RecentlyConfirmed } from '../security/decorators';
import { ZodBody, ZodPipe } from '../security/validation';
import { AccountDeletion } from './account-deletion';
import {
  ACCOUNT_EXPORTERS,
  IDENTITY,
  MODE_SOURCES,
  type AccountExporters,
  type ModeSources,
} from './tokens';

/** Modos, privacidad por modo y consentimientos de la cuenta propia (NUC-09, NUC-10, NUC-23, NUC-24). */
@Controller('v1')
export class PrivacyController {
  constructor(
    @Inject(IDENTITY) private readonly identity: Identity,
    private readonly deletion: AccountDeletion,
    /** Cada módulo aporta su parte de la copia; las de pilares que no están no aparecen. */
    @Inject(ACCOUNT_EXPORTERS) private readonly exporters: AccountExporters,
    @Inject(MODE_SOURCES) private readonly sources: ModeSources,
  ) {}

  /** Los modos tal como se aplican: lo que guarda un pilar manda sobre lo elegido aquí. */
  private async modesOf(accountId: string): Promise<ModeSettings[]> {
    return Promise.all(
      (await this.identity.modes.list(accountId)).map(async (settings) => ({
        ...settings,
        ...(await this.sources[settings.mode]?.read(accountId)),
      })),
    );
  }

  @Get('modes')
  async modes(@CurrentPrincipal() me: Principal): Promise<{ modes: ModeSettings[] }> {
    return { modes: await this.modesOf(me.accountId) };
  }

  @Put('modes/:mode')
  async updateMode(
    @CurrentPrincipal() me: Principal,
    @Param('mode', new ZodPipe(ModeKeySchema)) mode: ModeKey,
    @ZodBody(UpdateModeRequestSchema) body: UpdateModeRequest,
  ): Promise<ModeSettings> {
    // Antes de escribir en el pilar: un cambio a medias dejaría el modo distinto en cada sitio.
    const change = modeChange(mode, body);
    await this.sources[mode]?.write(me.accountId, change);
    await this.identity.modes.update(me.accountId, mode, change);
    return (await this.modesOf(me.accountId)).find((settings) => settings.mode === mode)!;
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
  @AllowClosed()
  @RecentlyConfirmed()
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
          modes: await this.modesOf(me.accountId),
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
  @AllowClosed()
  @RecentlyConfirmed()
  @HttpCode(204)
  @Throttle({ default: { limit: 3, ttl: 3_600_000 } })
  async deleteAccount(
    @CurrentPrincipal() me: Principal,
    @ZodBody(DeleteAccountRequestSchema) _body: { confirm: true },
  ): Promise<void> {
    // Con una recuperación en marcha, borrarla sería la forma de pararla del ladrón.
    await this.identity.recovery.assertMayStop(me);
    // Nadie escribe con esta cuenta mientras se vacía, tampoco desde aquí (CAR-03, FIN-02).
    await this.deletion.run(me.accountId, () => this.identity.sessions.closeAll(me.accountId));
  }
}
