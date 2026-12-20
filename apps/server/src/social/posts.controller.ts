import {
  CollectionCreateSchema,
  CommentCreateSchema,
  FeedQuerySchema,
  HashtagQuerySchema,
  HashtagSchema,
  IdSchema,
  PageQuerySchema,
  PostCreateSchema,
  PostUpdateSchema,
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
  type Media,
  type PageQuery,
  type Post as PostView,
  type PostCreate,
  type PostPage,
  type PostUpdate,
  type SavedOverview,
  type SavedQuery,
  type SaveRequest,
} from '@lumen/contracts';
import type { Social } from '@lumen/social';
import {
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Req,
  StreamableFile,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { PillarRoute } from '../security/decorators';
import { ZodBody, ZodPipe, ZodQuery } from '../security/validation';
import { SOCIAL } from './tokens';

const perHour = (limit: number) => ({ default: { limit, ttl: 3_600_000 } });
/** Subir fotos cuesta CPU (se vuelven a codificar): 120 por hora. */
const UPLOAD_THROTTLE = perHour(120);
const POST_THROTTLE = perHour(50);
const COMMENT_THROTTLE = perHour(300);
const LIKE_THROTTLE = perHour(1000);
const MEDIA_THROTTLE = perHour(5000);

const IdParam = (name: string) => Param(name, new ZodPipe(IdSchema));
const TagParam = () => Param('tag', new ZodPipe(HashtagSchema));

/** Publicaciones, feed, interacción, guardados, etiquetas y actividad (SOC-04, 11, 17, 30). */
@Controller('v1/social')
@PillarRoute('social')
export class SocialPostsController {
  constructor(@Inject(SOCIAL) private readonly social: Social) {}

  /** Foto en bruto: el servidor la limpia de metadatos y la vuelve a codificar (SEC-31). */
  @Put('media')
  @Throttle(UPLOAD_THROTTLE)
  uploadMedia(@CurrentPrincipal() me: Principal, @Req() req: Request): Promise<Media> {
    return this.social.media.upload(me.accountId, req);
  }

  @Get('media/:id')
  @Throttle(MEDIA_THROTTLE)
  @Header('Cache-Control', 'private, max-age=86400')
  async media(@CurrentPrincipal() me: Principal, @IdParam('id') id: string) {
    return new StreamableFile(await this.social.media.open(me.accountId, id), {
      type: 'image/jpeg',
    });
  }

  @Post('posts')
  @Throttle(POST_THROTTLE)
  createPost(
    @CurrentPrincipal() me: Principal,
    @ZodBody(PostCreateSchema) body: PostCreate,
  ): Promise<PostView> {
    return this.social.posts.create(me.accountId, body);
  }

  @Get('posts/:id')
  post(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<PostView> {
    return this.social.posts.get(me.accountId, id);
  }

  @Put('posts/:id')
  @Throttle(POST_THROTTLE)
  updatePost(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(PostUpdateSchema) body: PostUpdate,
  ): Promise<PostView> {
    return this.social.posts.update(me.accountId, id, body);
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

  @Get('feed')
  feed(
    @CurrentPrincipal() me: Principal,
    @ZodQuery(FeedQuerySchema) query: FeedQuery,
  ): Promise<PostPage> {
    return this.social.feed.feed(me.accountId, query.mode, query.cursor);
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
  comment(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(CommentCreateSchema) body: CommentCreate,
  ): Promise<Comment> {
    return this.social.interactions.comment(me.accountId, id, body.body);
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
  activity(@CurrentPrincipal() me: Principal): Promise<Activity> {
    return this.social.activity.get(me.accountId);
  }
}
