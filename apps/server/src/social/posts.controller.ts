import {
  CollectionCreateSchema,
  CommentCreateSchema,
  FeedQuerySchema,
  HashtagQuerySchema,
  PageQuerySchema,
  ReelsQuerySchema,
  PostCreateSchema,
  PostUpdateSchema,
  PostViewsSchema,
  SaveRequestSchema,
  SavedQuerySchema,
  type Activity,
  type Collection,
  type CollectionCreate,
  type Comment,
  type CommentCreate,
  type CommentPage,
  type FeedQuery,
  type HashtagInfo,
  type HashtagQuery,
  type LikeResponse,
  type PageQuery,
  type PeoplePage,
  type ReelsQuery,
  type Post as PostView,
  type PostCreate,
  type PostPage,
  type PostUpdate,
  type SavedOverview,
  type SavedQuery,
  type PostViews,
  type SaveRequest,
} from '@lumen/contracts';
import type { Social } from '@lumen/social';
import { Delete, Get, HttpCode, Inject, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { ZodBody, ZodQuery } from '../security/validation';
import { IdParam, perHour } from '../http/routes';
import { SocialRoutes, TagParam } from './routes';
import { LumenTagResolver } from './lumen-tags';
import { LaterFields } from '../http/later-fields';
import { SOCIAL } from './tokens';
import { ReportForwarder } from '../moderation/forwarder';

const POST_THROTTLE = perHour(50);
const COMMENT_THROTTLE = perHour(300);
const LIKE_THROTTLE = perHour(1000);
const VIEWS_THROTTLE = perHour(600);

/** Publicaciones, feed, interacción, guardados, etiquetas y actividad (SOC-04, 11, 17, 30). */
@SocialRoutes()
@LaterFields('alt')
export class SocialPostsController {
  constructor(
    @Inject(SOCIAL) private readonly social: Social,
    private readonly reports: ReportForwarder,
    private readonly lumenTags: LumenTagResolver,
  ) {}

  /** El filtro automático mira el pie y las descripciones al publicar y también al editar (TRV-07). */
  private screenPost(
    accountId: string,
    targetId: string,
    { caption, alts = {} }: Pick<PostCreate, 'caption' | 'alts'>,
  ): Promise<boolean> {
    return this.reports.screen(
      { origin: 'social', target: 'publicacion', targetId, accountId },
      [caption, ...Object.values(alts)].filter(Boolean).join('\n'),
    );
  }

  @Post('posts')
  @Throttle(POST_THROTTLE)
  async createPost(
    @CurrentPrincipal() me: Principal,
    @ZodBody(PostCreateSchema) body: PostCreate,
  ): Promise<PostView> {
    const tag = body.lumenTag ? await this.lumenTags.resolve(me.accountId, body.lumenTag) : null;
    const post = await this.social.posts.create(me.accountId, body, tag);
    await this.screenPost(me.accountId, post.id, body);
    await this.reports.screenMedia({
      ...{ origin: 'social', target: 'publicacion' },
      ...{ targetId: post.id, accountId: me.accountId },
    });
    return post;
  }

  @Get('posts/:id')
  @LaterFields('removed')
  post(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<PostView> {
    return this.social.posts.get(me.accountId, id);
  }

  @Put('posts/:id')
  @Throttle(POST_THROTTLE)
  async updatePost(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(PostUpdateSchema) body: PostUpdate,
  ): Promise<PostView> {
    const post = await this.social.posts.update(me.accountId, id, body);
    await this.screenPost(me.accountId, id, body);
    return post;
  }

  @Delete('posts/:id')
  @HttpCode(204)
  deletePost(@CurrentPrincipal() me: Principal, @IdParam('id') id: string) {
    return this.social.posts.remove(me.accountId, id);
  }

  @Get('profiles/:accountId/posts')
  postsOf(
    @CurrentPrincipal() me: Principal,
    @IdParam('accountId') accountId: string,
    @ZodQuery(PageQuerySchema) query: PageQuery,
  ): Promise<PostPage> {
    return this.social.posts.byAuthor(me.accountId, accountId, query.cursor);
  }

  @Get('reels')
  reels(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(ReelsQuerySchema) query: ReelsQuery,
  ): Promise<PostPage> {
    return this.social.feed.reels(me.accountId, query.cursor, query.scope);
  }

  @Get('profiles/:accountId/reels')
  reelsOf(
    @CurrentPrincipal() me: Principal,
    @IdParam('accountId') accountId: string,
    @ZodQuery(PageQuerySchema) query: PageQuery,
  ): Promise<PostPage> {
    return this.social.posts.byAuthor(me.accountId, accountId, query.cursor, true);
  }

  @Get('feed')
  feed(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(FeedQuerySchema) query: FeedQuery,
  ): Promise<PostPage> {
    return this.social.feed.feed(me.accountId, query.mode, query.cursor, query.limit);
  }

  /** Lo mirado en el feed, por lotes: solo ordena el «Para ti» de quien lo manda (SOC-11). */
  @Post('views')
  @HttpCode(204)
  @Throttle(VIEWS_THROTTLE)
  async views(
    @CurrentPrincipal() me: Principal,
    @ZodBody(PostViewsSchema) body: PostViews,
  ): Promise<void> {
    await this.social.recommendations.record(me.accountId, body.views);
  }

  /** Reiniciar las recomendaciones: se olvida lo mirado y «Para ti» vuelve a empezar. */
  @Delete('views')
  @HttpCode(204)
  @Throttle(POST_THROTTLE)
  async resetViews(@CurrentPrincipal() me: Principal): Promise<void> {
    await this.social.feed.resetTaste(me.accountId);
  }

  @Post('posts/:id/like')
  @Throttle(LIKE_THROTTLE)
  like(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<LikeResponse> {
    return this.social.interactions.like(me.accountId, id);
  }

  @Delete('posts/:id/like')
  @Throttle(LIKE_THROTTLE)
  unlike(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<LikeResponse> {
    return this.social.interactions.unlike(me.accountId, id);
  }

  @Get('posts/:id/likes')
  @LaterFields('private')
  likers(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodQuery(PageQuerySchema) query: PageQuery,
  ): Promise<PeoplePage> {
    return this.social.interactions.likers(me.accountId, id, query.cursor);
  }

  /** «No me interesa»: no se vuelve a recomendar (SOC-11). */
  @Put('posts/:id/not-interested')
  @HttpCode(204)
  @Throttle(LIKE_THROTTLE)
  notInterested(@CurrentPrincipal() me: Principal, @IdParam('id') id: string) {
    return this.social.safety.setNotInterested(me.accountId, id, true);
  }

  @Delete('posts/:id/not-interested')
  @HttpCode(204)
  @Throttle(LIKE_THROTTLE)
  interested(@CurrentPrincipal() me: Principal, @IdParam('id') id: string) {
    return this.social.safety.setNotInterested(me.accountId, id, false);
  }

  @Get('posts/:id/comments')
  comments(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodQuery(PageQuerySchema) query: PageQuery,
  ): Promise<CommentPage> {
    return this.social.interactions.list(me.accountId, id, query.cursor);
  }

  @Post('posts/:id/comments')
  @Throttle(COMMENT_THROTTLE)
  async comment(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(CommentCreateSchema) body: CommentCreate,
  ): Promise<Comment> {
    const comment = await this.social.interactions.comment(me.accountId, id, body.body);
    await this.reports.screen(
      { origin: 'social', target: 'comentario', targetId: comment.id, accountId: me.accountId },
      body.body,
    );
    return comment;
  }

  @Delete('comments/:id')
  @HttpCode(204)
  deleteComment(@CurrentPrincipal() me: Principal, @IdParam('id') id: string) {
    return this.social.interactions.deleteComment(me.accountId, id);
  }

  @Post('comments/:id/like')
  @HttpCode(204)
  @Throttle(LIKE_THROTTLE)
  likeComment(@CurrentPrincipal() me: Principal, @IdParam('id') id: string) {
    return this.social.interactions.likeComment(me.accountId, id, true);
  }

  @Delete('comments/:id/like')
  @HttpCode(204)
  @Throttle(LIKE_THROTTLE)
  unlikeComment(@CurrentPrincipal() me: Principal, @IdParam('id') id: string) {
    return this.social.interactions.likeComment(me.accountId, id, false);
  }

  @Put('posts/:id/save')
  @HttpCode(204)
  @Throttle(LIKE_THROTTLE)
  save(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(SaveRequestSchema) body: SaveRequest,
  ) {
    return this.social.saves.save(me.accountId, id, body.collectionId);
  }

  @Delete('posts/:id/save')
  @HttpCode(204)
  unsave(@CurrentPrincipal() me: Principal, @IdParam('id') id: string) {
    return this.social.saves.unsave(me.accountId, id);
  }

  @Get('saved')
  savedOverview(@CurrentPrincipal() me: Principal): Promise<SavedOverview> {
    return this.social.saves.overview(me.accountId);
  }

  @Get('saved/posts')
  @LaterFields('removed')
  saved(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(SavedQuerySchema) query: SavedQuery,
  ): Promise<PostPage> {
    return this.social.saves.list(me.accountId, query.collectionId, query.cursor);
  }

  @Post('collections')
  createCollection(
    @CurrentPrincipal() me: Principal,
    @ZodBody(CollectionCreateSchema) body: CollectionCreate,
  ): Promise<Collection> {
    return this.social.saves.createCollection(me.accountId, body.name);
  }

  @Put('collections/:id')
  @HttpCode(204)
  renameCollection(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(CollectionCreateSchema) body: CollectionCreate,
  ) {
    return this.social.saves.renameCollection(me.accountId, id, body.name);
  }

  @Delete('collections/:id')
  @HttpCode(204)
  deleteCollection(@CurrentPrincipal() me: Principal, @IdParam('id') id: string) {
    return this.social.saves.deleteCollection(me.accountId, id);
  }

  @Get('hashtags/:tag')
  hashtag(@CurrentPrincipal() me: Principal, @TagParam() tag: string): Promise<HashtagInfo> {
    return this.social.feed.hashtag(me.accountId, tag);
  }

  @Get('hashtags/:tag/posts')
  hashtagPosts(
    @CurrentPrincipal() me: Principal,
    @TagParam() tag: string,
    @ZodQuery(HashtagQuerySchema) query: HashtagQuery,
  ): Promise<PostPage> {
    return this.social.feed.hashtagPosts(me.accountId, tag, query.order, query.cursor);
  }

  @Post('hashtags/:tag/follow')
  followHashtag(@CurrentPrincipal() me: Principal, @TagParam() tag: string): Promise<HashtagInfo> {
    return this.social.feed.followHashtag(me.accountId, tag, true);
  }

  @Delete('hashtags/:tag/follow')
  unfollowHashtag(
    @CurrentPrincipal() me: Principal,
    @TagParam() tag: string,
  ): Promise<HashtagInfo> {
    return this.social.feed.followHashtag(me.accountId, tag, false);
  }

  @Get('activity')
  @LaterFields('private', 'accepted', 'preview')
  activity(@CurrentPrincipal() me: Principal): Promise<Activity> {
    return this.social.activity.get(me.accountId);
  }
}
