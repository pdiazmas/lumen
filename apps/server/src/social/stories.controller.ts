import {
  HighlightSaveSchema,
  PollVoteSchema,
  StoryAnswerSchema,
  StoryCreateSchema,
  type HighlightDetail,
  type HighlightList,
  type HighlightSave,
  type PollVote,
  type Story,
  type StoryAnswer,
  type StoryCreate,
  type StoryInsights,
  type StoryList,
  type StoryTray,
} from '@lumen/contracts';
import { stickerText, type Social } from '@lumen/social';
import { Delete, Get, HttpCode, Inject, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { ReportedTarget } from '@lumen/moderation';
import { ReportForwarder } from '../moderation/forwarder';
import { CurrentPrincipal, type Principal } from '../security/auth';
import { ZodBody } from '../security/validation';
import { IdParam, perHour } from '../http/routes';
import { SocialRoutes } from './routes';
import { SOCIAL } from './tokens';

const STORY_THROTTLE = perHour(100);
const REACT_THROTTLE = perHour(1000);
const VIEW_THROTTLE = perHour(5000);
const HIGHLIGHT_THROTTLE = perHour(100);

/** Historias de 24 horas y destacadas del perfil (SOC-08, SOC-09). */
@SocialRoutes()
export class SocialStoriesController {
  constructor(
    @Inject(SOCIAL) private readonly social: Social,
    private readonly reports: ReportForwarder,
  ) {}

  @Post('stories')
  @Throttle(STORY_THROTTLE)
  async create(
    @CurrentPrincipal() me: Principal,
    @ZodBody(StoryCreateSchema) body: StoryCreate,
  ): Promise<Story> {
    const story = await this.social.stories.create(me.accountId, body);
    const target: ReportedTarget = {
      ...{ origin: 'social', target: 'historia' },
      ...{ targetId: story.id, accountId: me.accountId },
    };
    await this.reports.screen(target, stickerText(body.stickers));
    await this.reports.screenMedia(target);
    return story;
  }

  @Get('stories/tray')
  tray(@CurrentPrincipal() me: Principal): Promise<StoryTray> {
    return this.social.stories.tray(me.accountId);
  }

  @Get('stories/mine')
  mine(@CurrentPrincipal() me: Principal): Promise<StoryList> {
    return this.social.stories.mine(me.accountId);
  }

  @Get('profiles/:accountId/stories')
  ofAuthor(
    @CurrentPrincipal() me: Principal,
    @IdParam('accountId') accountId: string,
  ): Promise<StoryList> {
    return this.social.stories.ofAuthor(me.accountId, accountId);
  }

  @Get('stories/:id')
  story(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<Story> {
    return this.social.stories.get(me.accountId, id);
  }

  @Post('stories/:id/view')
  @HttpCode(204)
  @Throttle(VIEW_THROTTLE)
  view(@CurrentPrincipal() me: Principal, @IdParam('id') id: string) {
    return this.social.stories.markSeen(me.accountId, id);
  }

  @Post('stories/:id/poll')
  @Throttle(REACT_THROTTLE)
  vote(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(PollVoteSchema) body: PollVote,
  ): Promise<Story> {
    return this.social.stories.vote(me.accountId, id, body.option);
  }

  @Post('stories/:id/answers')
  @HttpCode(204)
  @Throttle(REACT_THROTTLE)
  answer(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(StoryAnswerSchema) body: StoryAnswer,
  ) {
    return this.social.stories.answer(me.accountId, id, body.text);
  }

  @Get('stories/:id/insights')
  insights(@CurrentPrincipal() me: Principal, @IdParam('id') id: string): Promise<StoryInsights> {
    return this.social.stories.insights(me.accountId, id);
  }

  @Delete('stories/:id')
  @HttpCode(204)
  remove(@CurrentPrincipal() me: Principal, @IdParam('id') id: string) {
    return this.social.stories.remove(me.accountId, id);
  }

  @Get('profiles/:accountId/highlights')
  highlightsOf(
    @CurrentPrincipal() me: Principal,
    @IdParam('accountId') accountId: string,
  ): Promise<HighlightList> {
    return this.social.highlights.list(me.accountId, accountId);
  }

  @Get('highlights/:id')
  highlight(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
  ): Promise<HighlightDetail> {
    return this.social.highlights.get(me.accountId, id);
  }

  @Post('highlights')
  @Throttle(HIGHLIGHT_THROTTLE)
  createHighlight(
    @CurrentPrincipal() me: Principal,
    @ZodBody(HighlightSaveSchema) body: HighlightSave,
  ): Promise<HighlightDetail> {
    return this.social.highlights.create(me.accountId, body);
  }

  @Put('highlights/:id')
  @Throttle(HIGHLIGHT_THROTTLE)
  updateHighlight(
    @CurrentPrincipal() me: Principal,
    @IdParam('id') id: string,
    @ZodBody(HighlightSaveSchema) body: HighlightSave,
  ): Promise<HighlightDetail> {
    return this.social.highlights.update(me.accountId, id, body);
  }

  @Delete('highlights/:id')
  @HttpCode(204)
  removeHighlight(@CurrentPrincipal() me: Principal, @IdParam('id') id: string) {
    return this.social.highlights.remove(me.accountId, id);
  }
}
