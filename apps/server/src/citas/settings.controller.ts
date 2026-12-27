import {
  DatingVisibilitySchema,
  HiddenContactsSchema,
  HidePersonSchema,
  PlanChangeSchema,
  type DatingHidden,
  type DatingVisibility,
  type HiddenContacts,
  type HidePerson,
  type PlanChange,
  type ReceivedLikes,
} from '@lumen/contracts';
import { CitasEndpoints, CitasRoutes } from './routes';
import { Delete, Get, HttpCode, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IdParam, perDay, perHour } from '../http/routes';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { AllowFrozen, AllowUnverified, WhilePaused } from '../security/decorators';
import { ZodBody } from '../security/validation';

const SETTINGS_THROTTLE = perHour(60);
/**
 * Ocultarse de una cuenta de Social y volver a abrir un perfil diría si es suyo. Bloquear también, así
 * que no se puede cerrar del todo: se encarece.
 */
const HIDE_THROTTLE = perDay(20);
/** Subir la agenda es caro y sensible: pocas veces por hora. */
const CONTACTS_THROTTLE = perHour(10);
const READ_THROTTLE = perHour(600);

/** Pausa, incógnito, ocultarse, planes y likes recibidos (CIT-09, CIT-28, CIT-30, CIT-36). */
@CitasRoutes()
export class CitasSettingsController extends CitasEndpoints {
  @Put('visibility')
  @HttpCode(204)
  @Throttle(SETTINGS_THROTTLE)
  async visibility(
    @CurrentPrincipal() me: Principal,
    @ZodBody(DatingVisibilitySchema) body: DatingVisibility,
  ): Promise<void> {
    await this.citas.profiles.setVisibility(me.accountId, body);
  }

  @Get('likes/received')
  @Throttle(READ_THROTTLE)
  async received(@CurrentPrincipal() me: Principal): Promise<ReceivedLikes> {
    await this.citas.profiles.seen(me.accountId);
    return this.citas.matches.received(me.accountId);
  }

  @Get('hidden')
  @Throttle(READ_THROTTLE)
  hidden(@CurrentPrincipal() me: Principal): Promise<DatingHidden> {
    return this.citas.hidden.list(me.accountId);
  }

  /** Los teléfonos solo sirven para encontrar sus cuentas: no se guardan ni se registran. */
  @Put('hidden/contacts')
  @Throttle(CONTACTS_THROTTLE)
  hideContacts(
    @CurrentPrincipal() me: Principal,
    @ZodBody(HiddenContactsSchema) body: HiddenContacts,
  ): Promise<DatingHidden> {
    return this.citas.hidden.hideContacts(me.accountId, body.phones);
  }

  @Delete('hidden/contacts')
  @HttpCode(204)
  @Throttle(SETTINGS_THROTTLE)
  async showContacts(@CurrentPrincipal() me: Principal): Promise<void> {
    await this.citas.hidden.showContacts(me.accountId);
  }

  @Post('hidden')
  @HttpCode(204)
  @Throttle(HIDE_THROTTLE)
  async hidePerson(
    @CurrentPrincipal() me: Principal,
    @ZodBody(HidePersonSchema) body: HidePerson,
  ): Promise<void> {
    await this.citas.hidden.hidePerson(me.accountId, body.accountId);
  }

  @Delete('hidden/:accountId')
  @HttpCode(204)
  @Throttle(SETTINGS_THROTTLE)
  async showPerson(
    @CurrentPrincipal() me: Principal,
    @IdParam('accountId') accountId: string,
  ): Promise<void> {
    await this.citas.hidden.showPerson(me.accountId, accountId);
  }

  /** Cambio de plan (CIT-30): la compra la confirma la tienda del servidor, hoy simulada. */
  @Put('plan')
  @HttpCode(204)
  @Throttle(SETTINGS_THROTTLE)
  async plan(
    @CurrentPrincipal() me: Principal,
    @ZodBody(PlanChangeSchema) body: PlanChange,
  ): Promise<void> {
    await this.citas.plans.change(me.accountId, body);
  }

  /** Dejar el plan de pago, también con la cuenta congelada: se seguiría cobrando sin poder usarlo. */
  @Delete('plan')
  @HttpCode(204)
  @AllowFrozen()
  @AllowUnverified()
  @WhilePaused()
  @Throttle(SETTINGS_THROTTLE)
  async leavePlan(@CurrentPrincipal() me: Principal): Promise<void> {
    await this.citas.plans.leave(me.accountId);
  }
}
