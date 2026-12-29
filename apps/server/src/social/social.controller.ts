import {
  BestFriendsRequestSchema,
  PageQuerySchema,
  PeopleQuerySchema,
  ProfilePhotoSchema,
  SocialProfileUpdateSchema,
  UsernameSchema,
  type BestFriends,
  type BestFriendsRequest,
  type FollowResponse,
  type PageQuery,
  type PeopleQuery,
  type PeoplePage,
  type ProfilePhoto,
  type SocialProfile,
  type SocialProfileUpdate,
} from '@lumen/contracts';
import type { Social } from '@lumen/social';
import { Delete, Get, HttpCode, Inject, Param, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { ReportForwarder, wholeAccount } from '../moderation/forwarder';
import { ZodBody, ZodPipe, ZodQuery } from '../security/validation';
import { IdParam, perHour } from '../http/routes';
import { LaterFields } from '../http/later-fields';
import { SocialRoutes } from './routes';
import { SOCIAL } from './tokens';
import { ProfileReads } from '../security/throttling';

/** Seguir y dejar de seguir sin parar es abuso: 200 cambios por hora. */
const FOLLOW_THROTTLE = perHour(200);
const AccountParam = () => IdParam('accountId');

/** Perfil social, seguir, solicitudes y mejores amigos (SOC-01, SOC-02, SOC-03). */
@SocialRoutes()
export class SocialController {
  constructor(
    @Inject(SOCIAL) private readonly social: Social,
    private readonly reports: ReportForwarder,
  ) {}

  @Get('profile')
  own(@CurrentPrincipal() me: Principal): Promise<SocialProfile> {
    return this.social.profiles.own(me.accountId);
  }

  @Put('profile')
  update(
    @CurrentPrincipal() me: Principal,
    @ZodBody(SocialProfileUpdateSchema) body: SocialProfileUpdate,
  ): Promise<SocialProfile> {
    return this.social.profiles.update(me.accountId, body);
  }

  @Put('profile/photo')
  async setPhoto(
    @CurrentPrincipal() me: Principal,
    @ZodBody(ProfilePhotoSchema) body: ProfilePhoto,
  ): Promise<SocialProfile> {
    const profile = await this.social.profiles.setPhoto(me.accountId, body.mediaId);
    await this.reports.screenMedia(wholeAccount(me.accountId));
    return profile;
  }

  @ProfileReads()
  @Get('profiles/:username')
  profile(
    @CurrentPrincipal() me: Principal,
    @Param('username', new ZodPipe(UsernameSchema)) username: string,
  ): Promise<SocialProfile> {
    return this.social.profiles.byUsername(me.accountId, username);
  }

  @ProfileReads()
  @Get('profiles/:accountId/followers')
  @LaterFields('private')
  followers(
    @CurrentPrincipal() me: Principal,
    @AccountParam() accountId: string,
    @ZodQuery(PeopleQuerySchema) query: PeopleQuery,
  ): Promise<PeoplePage> {
    return this.social.follows.list(me.accountId, accountId, 'followers', query);
  }

  @ProfileReads()
  @Get('profiles/:accountId/following')
  @LaterFields('private')
  following(
    @CurrentPrincipal() me: Principal,
    @AccountParam() accountId: string,
    @ZodQuery(PeopleQuerySchema) query: PeopleQuery,
  ): Promise<PeoplePage> {
    return this.social.follows.list(me.accountId, accountId, 'following', query);
  }

  @Post('follows/:accountId')
  @Throttle(FOLLOW_THROTTLE)
  async follow(
    @CurrentPrincipal() me: Principal,
    @AccountParam() accountId: string,
  ): Promise<FollowResponse> {
    return { following: await this.social.follows.follow(me.accountId, accountId) };
  }

  @Delete('follows/:accountId')
  @HttpCode(204)
  @Throttle(FOLLOW_THROTTLE)
  unfollow(@CurrentPrincipal() me: Principal, @AccountParam() accountId: string) {
    return this.social.follows.unfollow(me.accountId, accountId);
  }

  @Delete('followers/:accountId')
  @HttpCode(204)
  removeFollower(@CurrentPrincipal() me: Principal, @AccountParam() accountId: string) {
    return this.social.follows.removeFollower(me.accountId, accountId);
  }

  @Get('follow-requests')
  @LaterFields('private')
  requests(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(PageQuerySchema) query: PageQuery,
  ): Promise<PeoplePage> {
    return this.social.follows.requests(me.accountId, query.cursor);
  }

  @Post('follow-requests/:accountId')
  @HttpCode(204)
  accept(@CurrentPrincipal() me: Principal, @AccountParam() accountId: string) {
    return this.social.follows.accept(me.accountId, accountId);
  }

  @Delete('follow-requests/:accountId')
  @HttpCode(204)
  decline(@CurrentPrincipal() me: Principal, @AccountParam() accountId: string) {
    return this.social.follows.decline(me.accountId, accountId);
  }

  @Get('best-friends')
  bestFriends(@CurrentPrincipal() me: Principal): Promise<BestFriends> {
    return this.social.bestFriends.get(me.accountId);
  }

  @Put('best-friends')
  setBestFriends(
    @CurrentPrincipal() me: Principal,
    @ZodBody(BestFriendsRequestSchema) body: BestFriendsRequest,
  ): Promise<BestFriends> {
    return this.social.bestFriends.set(me.accountId, body.accountIds);
  }
}
