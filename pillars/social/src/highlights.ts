import {
  LumenError,
  type Highlight,
  type HighlightDetail,
  type HighlightList,
  type HighlightSave,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, count, eq, inArray } from 'drizzle-orm';
import type { SocialContext } from './context';
import { highlights, highlightStories, media, stories } from './schema';
import type { StoryService } from './stories';
import type { StoryRow, Visibility } from './visibility';

const HIGHLIGHTS_MAX = 100;

type HighlightRow = typeof highlights.$inferSelect;

/**
 * Destacadas del perfil (SOC-09): colecciones de historias propias que siguen visibles tras las
 * 24 horas, para quien puede ver el perfil y entra en el público de cada historia.
 */
export class HighlightService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly visibility: Visibility,
    private readonly stories: StoryService,
  ) {}

  async list(viewerId: string, ownerId: string): Promise<HighlightList> {
    if (!(await this.visibility.canSee(viewerId, ownerId))) throw new LumenError('NOT_FOUND');
    const rows = await this.ctx.db
      .select()
      .from(highlights)
      .where(eq(highlights.ownerId, ownerId))
      .orderBy(asc(highlights.createdAt));
    const storiesOf = await this.visibleStories(
      viewerId,
      ownerId,
      rows.map((r) => r.id),
    );
    const covers = await this.covers([...storiesOf.values()].flatMap((list) => list.slice(0, 1)));
    return {
      highlights: rows.flatMap((row) => {
        const list = storiesOf.get(row.id) ?? [];
        return list.length ? [summary(row, list, covers)] : [];
      }),
    };
  }

  async get(viewerId: string, highlightId: string): Promise<HighlightDetail> {
    const row = await this.row(highlightId);
    if (!(await this.visibility.canSee(viewerId, row.ownerId))) throw new LumenError('NOT_FOUND');
    const list = (await this.visibleStories(viewerId, row.ownerId, [row.id])).get(row.id) ?? [];
    if (!list.length) throw new LumenError('NOT_FOUND');
    const covers = await this.covers(list.slice(0, 1));
    return {
      ...summary(row, list, covers),
      stories: await this.stories.hydrate(viewerId, list),
    };
  }

  async create(ownerId: string, input: HighlightSave): Promise<HighlightDetail> {
    const [owned] = await this.ctx.db
      .select({ n: count() })
      .from(highlights)
      .where(eq(highlights.ownerId, ownerId));
    if ((owned?.n ?? 0) >= HIGHLIGHTS_MAX) throw new LumenError('VALIDATION_FAILED');
    await this.ownStories(ownerId, input.storyIds);
    const id = uuidv7();
    await this.ctx.db.transaction(async (tx) => {
      await tx
        .insert(highlights)
        .values({ id, ownerId, title: input.title, createdAt: this.ctx.clock.now() });
      await tx.insert(highlightStories).values(positions(id, input.storyIds));
    });
    return this.get(ownerId, id);
  }

  async update(
    ownerId: string,
    highlightId: string,
    input: HighlightSave,
  ): Promise<HighlightDetail> {
    await this.own(ownerId, highlightId);
    await this.ownStories(ownerId, input.storyIds);
    await this.ctx.db.transaction(async (tx) => {
      await tx.update(highlights).set({ title: input.title }).where(eq(highlights.id, highlightId));
      await tx.delete(highlightStories).where(eq(highlightStories.highlightId, highlightId));
      await tx.insert(highlightStories).values(positions(highlightId, input.storyIds));
    });
    return this.get(ownerId, highlightId);
  }

  async remove(ownerId: string, highlightId: string): Promise<void> {
    await this.own(ownerId, highlightId);
    await this.ctx.db.delete(highlights).where(eq(highlights.id, highlightId));
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(highlights).where(eq(highlights.ownerId, accountId));
  }

  /** Historias de cada destacada que quien mira puede ver, en el orden que eligió la autora. */
  private async visibleStories(
    viewerId: string,
    ownerId: string,
    highlightIds: string[],
  ): Promise<Map<string, StoryRow[]>> {
    if (!highlightIds.length) return new Map();
    const rows = await this.ctx.db
      .select({ highlightId: highlightStories.highlightId, story: stories })
      .from(highlightStories)
      .innerJoin(stories, eq(stories.id, highlightStories.storyId))
      .where(inArray(highlightStories.highlightId, highlightIds))
      .orderBy(asc(highlightStories.position));
    const closeFriend =
      viewerId === ownerId || (await this.visibility.isBestFriend(ownerId, viewerId));
    const result = new Map<string, StoryRow[]>();
    for (const { highlightId, story } of rows) {
      if (story.audience === 'mejores-amigos' && !closeFriend) continue;
      // Lo retirado por moderación solo lo sigue viendo su autora.
      if (story.removedAt && viewerId !== ownerId) continue;
      result.set(highlightId, [...(result.get(highlightId) ?? []), story]);
    }
    return result;
  }

  private async covers(firstStories: StoryRow[]): Promise<Map<string, string>> {
    if (!firstStories.length) return new Map();
    const rows = await this.ctx.db
      .select({ storyId: media.storyId, id: media.id })
      .from(media)
      .where(
        inArray(
          media.storyId,
          firstStories.map((s) => s.id),
        ),
      );
    return new Map(rows.flatMap((r) => (r.storyId ? [[r.storyId, r.id] as const] : [])));
  }

  private async ownStories(ownerId: string, storyIds: string[]): Promise<void> {
    const rows = await this.ctx.db
      .select({ id: stories.id })
      .from(stories)
      .where(and(eq(stories.authorId, ownerId), inArray(stories.id, storyIds)));
    if (rows.length !== storyIds.length) throw new LumenError('NOT_FOUND');
  }

  private async row(highlightId: string): Promise<HighlightRow> {
    const [row] = await this.ctx.db.select().from(highlights).where(eq(highlights.id, highlightId));
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  private async own(ownerId: string, highlightId: string): Promise<void> {
    const row = await this.row(highlightId);
    if (row.ownerId !== ownerId) throw new LumenError('NOT_FOUND');
  }
}

const positions = (highlightId: string, storyIds: string[]) =>
  storyIds.map((storyId, position) => ({
    highlightId,
    storyId,
    position,
  }));

const summary = (row: HighlightRow, list: StoryRow[], covers: Map<string, string>): Highlight => ({
  id: row.id,
  title: row.title,
  cover: covers.get(list[0]!.id) ?? null,
  count: list.length,
});
