import {
  ArchiveRequestSchema,
  CollaborationAnswerSchema,
  CollaboratorsRequestSchema,
  ExploreQuerySchema,
  ExploreSearchQuerySchema,
  PageQuerySchema,
  PlaceQuerySchema,
  TaggedQuerySchema,
  RepostCreateSchema,
  type ArchiveRequest,
  type CollaborationAnswer,
  type CollaboratorsRequest,
  type ExploreQuery,
  type ExploreSearch,
  type ExploreSearchQuery,
  type PageQuery,
  type PlaceQuery,
  type TaggedQuery,
  type Post as PostView,
  type PostPage,
  type RepostCreate,
  type RepostPage,
} from '@lumen/contracts';
import type { Social } from '@lumen/social';
import { Delete, Get, HttpCode, Inject, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { ZodBody, ZodQuery } from '../security/validation';
import { IdParam, perHour } from '../http/routes';
import { LaterFields } from '../http/later-fields';
import { SocialRoutes } from './routes';
import { SOCIAL } from './tokens';
import { ProfileReads } from '../security/throttling';

const SEARCH_THROTTLE = perHour(600);
const CHANGE_THROTTLE = perHour(200);

/** Explorar, lugares, reposts, colaboraciones y archivo (SOC-12, 14, 16, 33). */
@SocialRoutes()
@LaterFields('alt')
export class SocialDiscoveryController {
  constructor(@Inject(SOCIAL) private readonly social: Social) {}

  @Get('explore')
  explore(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(ExploreQuerySchema) query: ExploreQuery,
  ): Promise<PostPage> {
    return this.social.feed.explore(me.accountId, query.interest, query.cursor);
  }

  @ProfileReads()
  @Get('explore/search')
  @Throttle(SEARCH_THROTTLE)
  search(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(ExploreSearchQuerySchema) query: ExploreSearchQuery,
  ): Promise<ExploreSearch> {
    return this.social.search.search(me.accountId, query.q);
  }

  @Get('places')
  place(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(PlaceQuerySchema) query: PlaceQuery,
  ): Promise<PostPage> {
    return this.social.feed.place(me.accountId, query.name, query.cursor);
  }

  @Get('lumen-tagged')
  lumenTagged(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(TaggedQuerySchema) query: TaggedQuery,
  ): Promise<PostPage> {
    return this.social.feed.lumenTagged(me.accountId, query, query.cursor);
  }

  @Put('posts/:id/repost')
  @Throttle(CHANGE_THROTTLE)
  @HttpCode(204)
  repost(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(RepostCreateSchema) body: RepostCreate,
  ): Promise<void> {
    return this.social.reposts.create(me.accountId, id, body.note);
  }

  @Delete('posts/:id/repost')
  @HttpCode(204)
  unrepost(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.social.reposts.remove(me.accountId, id);
  }

  @Get('profiles/:accountId/reposts')
  repostsOf(
    @CurrentPrincipal() me: Principal,
    @IdParam('accountId') accountId: string,
    @ZodQuery(PageQuerySchema) query: PageQuery,
  ): Promise<RepostPage> {
    return this.social.reposts.list(me.accountId, accountId, query.cursor);
  }

  @Get('profiles/:accountId/tagged')
  tagged(
    @CurrentPrincipal() me: Principal,
    @IdParam('accountId') accountId: string,
    @ZodQuery(PageQuerySchema) query: PageQuery,
  ): Promise<PostPage> {
    return this.social.posts.tagged(me.accountId, accountId, query.cursor);
  }

  @Put('posts/:id/collaborators')
  @LaterFields('removed')
  @Throttle(CHANGE_THROTTLE)
  async collaborators(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(CollaboratorsRequestSchema) body: CollaboratorsRequest,
  ): Promise<PostView> {
    await this.social.collaborations.set(me.accountId, id, body.accountIds);
    return this.social.posts.get(me.accountId, id);
  }

  @Put('posts/:id/collaboration')
  @Throttle(CHANGE_THROTTLE)
  @HttpCode(204)
  answer(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(CollaborationAnswerSchema) body: CollaborationAnswer,
  ): Promise<void> {
    return this.social.collaborations.answer(me.accountId, id, body.accept);
  }

  @Put('posts/:id/archive')
  @Throttle(CHANGE_THROTTLE)
  archive(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(ArchiveRequestSchema) body: ArchiveRequest,
  ): Promise<PostView> {
    return this.social.posts.setArchived(me.accountId, id, body.archived);
  }

  /** Quitar mi etiqueta de la publicación de otra persona. */
  @Delete('posts/:id/tag')
  @HttpCode(204)
  untag(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<void> {
    return this.social.posts.untag(me.accountId, id);
  }

  @Get('archive/posts')
  @LaterFields('removed')
  archived(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(PageQuerySchema) query: PageQuery,
  ): Promise<PostPage> {
    return this.social.posts.archive(me.accountId, query.cursor);
  }
}
