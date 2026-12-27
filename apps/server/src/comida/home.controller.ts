import type { Comida } from '@lumen/comida';
import {
  GroupOrderCreateSchema,
  HOME_FRIENDS_SHOWN,
  type ComidaHome,
  type GroupOrder,
  type GroupOrderCreate,
} from '@lumen/contracts';
import type { Identity } from '@lumen/identity';
import type { IdentityPort, Social } from '@lumen/social';
import { Controller, Delete, Get, HttpCode, Inject, Optional, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { LaterFields } from '../http/later-fields';
import {
  CurrentPrincipal,
  IdParam,
  PillarRoute,
  ZodBody,
  perHour,
  type Principal,
} from '../http/pillar';
import { IDENTITY } from '../identity/tokens';
import { socialIdentityPort } from '../social/bootstrap';
import { SOCIAL } from '../social/tokens';
import { COMIDA } from './tokens';

/** A cuántas personas seguidas se mira para «Lo recomiendan». */
const FOLLOWED_MAX = 500;
const RECOMMEND_THROTTLE = perHour(60);
const GROUP_THROTTLE = perHour(20);

/**
 * Portada personal de Comida, recomendaciones y pedidos de grupo (COM-01, COM-08, COM-14, COM-19). A quién sigue cada persona
 * lo sabe Social y qué se recomienda lo sabe Comida: se cruzan aquí, y ninguno conoce al otro.
 */
@Controller('v1/comida')
@LaterFields('opensAt', 'personal', 'where')
@PillarRoute('comida')
export class ComidaHomeController {
  private readonly people: Pick<IdentityPort, 'profiles'>;

  constructor(
    @Inject(COMIDA) private readonly comida: Comida,
    @Inject(IDENTITY) private readonly identity: Identity,
    @Optional() @Inject(SOCIAL) private readonly social?: Social,
  ) {
    // Quien ha apagado Social tampoco sale nombrado aquí (NUC-09).
    this.people = socialIdentityPort(identity);
  }

  @Get('home')
  async home(@CurrentPrincipal() me: Principal): Promise<ComidaHome> {
    const followed = (await this.social?.follows.followingIds(me.accountId, FOLLOWED_MAX)) ?? [];
    const [modules, picks] = await Promise.all([
      this.comida.home.modules(me.accountId),
      this.comida.home.recommendedBy(me.accountId, followed),
    ]);
    const shown = picks.flatMap((pick) => pick.by.slice(0, HOME_FRIENDS_SHOWN));
    const profiles = new Map(
      (await this.people.profiles([...new Set(shown)], me.accountId)).map((p) => [p.accountId, p]),
    );
    const friends = picks.flatMap(({ restaurant, by }) => {
      const people = by.slice(0, HOME_FRIENDS_SHOWN).flatMap((id) => profiles.get(id) ?? []);
      // Sin nadie a quien nombrar (cuentas dadas de baja), la recomendación no se enseña.
      return people.length ? [{ restaurant, people, others: by.length - people.length }] : [];
    });
    return { ...modules, friends };
  }

  @Put('restaurants/:id/recommendation')
  @HttpCode(204)
  @Throttle(RECOMMEND_THROTTLE)
  recommend(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.comida.restaurants.setRecommended(me.accountId, id, true);
  }

  @Delete('restaurants/:id/recommendation')
  @HttpCode(204)
  unrecommend(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.comida.restaurants.setRecommended(me.accountId, id, false);
  }

  /** Pone nombre a las partes de un pedido de grupo; Comida solo sabe de cuentas. */
  private async group(me: Principal, id: string): Promise<GroupOrder> {
    const { hostId, parts, ...group } = await this.comida.groups.get(me.accountId, id);
    const profiles = new Map(
      (await this.identity.directory.profiles(parts.map((part) => part.ownerId))).map((p) => [
        p.accountId,
        p,
      ]),
    );
    return {
      ...group,
      host: hostId === me.accountId,
      parts: parts.map(({ ownerId, ...part }) => ({
        ...part,
        person: profiles.get(ownerId) ?? null,
        mine: ownerId === me.accountId,
      })),
    };
  }

  /** Abre un pedido de grupo (COM-14). Quien tenga su enlace podrá verlo y sumarse. */
  @Post('groups')
  @LaterFields('freeDelivery')
  @Throttle(GROUP_THROTTLE)
  async openGroup(
    @CurrentPrincipal() me: Principal,
    @ZodBody(GroupOrderCreateSchema) body: GroupOrderCreate,
  ): Promise<GroupOrder> {
    const created = await this.comida.groups.create(me.accountId, body);
    return this.group(me, created.id);
  }

  @Get('groups/:id')
  @LaterFields('freeDelivery')
  getGroup(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<GroupOrder> {
    return this.group(me, id);
  }

  @Post('groups/:id/close')
  @HttpCode(204)
  closeGroup(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.comida.groups.close(me.accountId, id);
  }
}
