import {
  containsWord,
  LumenError,
  STORY_HOURS,
  type Sticker,
  type Story,
  type StoryCreate,
  type StoryInsights,
  type StoryList,
  type StoryTray,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, count, desc, eq, gt, inArray, isNull, lt, notInArray, or } from 'drizzle-orm';
import { socialCards } from './cards';
import type { SocialContext } from './context';
import { noneOf } from './queries';
import type { FollowService } from './follows';
import { toMedia, type MediaService } from './media';
import type { SafetyService } from './safety';
import {
  bestFriends,
  highlights,
  highlightStories,
  media,
  pollVotes,
  stories,
  storyAnswers,
  storyViews,
} from './schema';
import type { Tagging } from './tagging';
import type { StoryRow, Visibility } from './visibility';

const STORY_MS = STORY_HOURS * 3600_000;
const OWN_STORIES_MAX = 100;
const FOLLOWED_MAX = 5000;
/** Respuestas de una misma persona a la pregunta de una historia. */
const ANSWERS_MAX = 5;
/** Quién vio una historia deja de guardarse pasado este tiempo, como lo mirado en el feed. */
const VIEW_RETENTION_MS = 90 * 24 * 3600_000;

const pollOf = (stickers: Sticker[]) => stickers.find((s) => s.kind === 'encuesta');

/** Historias de 24 horas con stickers, vistas, encuestas y preguntas (SOC-08). */
export class StoryService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly visibility: Visibility,
    private readonly follows: FollowService,
    private readonly media: MediaService,
    private readonly tagging: Tagging,
    private readonly safety: SafetyService,
  ) {}

  async create(authorId: string, input: StoryCreate): Promise<Story> {
    await this.ctx.identity.assertModeOn(authorId);
    await this.media.unused(authorId, [input.mediaId]);
    const mentioned = await this.mentionedIds(authorId, input.stickers);
    const now = this.ctx.clock.now();
    const story = {
      id: uuidv7(),
      authorId,
      audience: input.audience,
      stickers: input.stickers,
      createdAt: now,
      expiresAt: new Date(now.getTime() + STORY_MS),
    };
    await this.ctx.db.transaction(async (tx) => {
      await tx.insert(stories).values(story);
      await this.media.claim(tx, authorId, [input.mediaId], { storyId: story.id });
      await this.tagging.insertMentions(tx, { storyId: story.id }, authorId, mentioned);
    });
    return this.get(authorId, story.id);
  }

  async get(viewerId: string, storyId: string): Promise<Story> {
    const [story] = await this.hydrate(viewerId, [await this.visibility.story(viewerId, storyId)]);
    if (!story) throw new LumenError('NOT_FOUND');
    return story;
  }

  /** Fila del feed: tú primero y después lo que no has visto de quien sigues (m-soc-feed). */
  async tray(viewerId: string): Promise<StoryTray> {
    const followed = await this.follows.followingIds(viewerId, FOLLOWED_MAX);
    // A quien se sigue ya se le puede ver: no hace falta preguntarlo autora por autora (EST-21).
    const rows = await this.active(viewerId, [viewerId, ...followed], false);
    const list = await this.hydrate(viewerId, rows);
    const byAuthor = new Map<string, Story[]>();
    for (const story of list) {
      byAuthor.set(story.author.accountId, [
        ...(byAuthor.get(story.author.accountId) ?? []),
        story,
      ]);
    }
    const rings = [...byAuthor.values()].map((group) => ({
      author: group[0]!.author,
      stories: group,
      seen: group.every((s) => s.seen),
    }));
    const latest = (ring: (typeof rings)[number]) => ring.stories.at(-1)!.createdAt;
    rings.sort(
      (a, b) =>
        Number(b.author.accountId === viewerId) - Number(a.author.accountId === viewerId) ||
        Number(a.seen) - Number(b.seen) ||
        latest(b).localeCompare(latest(a)),
    );
    return { rings };
  }

  /** Historias activas de una cuenta, en orden de publicación. */
  async ofAuthor(viewerId: string, authorId: string): Promise<StoryList> {
    if (!(await this.visibility.canSee(viewerId, authorId))) throw new LumenError('NOT_FOUND');
    return { stories: await this.hydrate(viewerId, await this.active(viewerId, [authorId])) };
  }

  /** Todas las propias, también las caducadas, para elegir destacadas. */
  async mine(authorId: string): Promise<StoryList> {
    const rows = await this.ctx.db
      .select()
      .from(stories)
      .where(eq(stories.authorId, authorId))
      .orderBy(desc(stories.createdAt))
      .limit(OWN_STORIES_MAX);
    return { stories: await this.hydrate(authorId, rows) };
  }

  async markSeen(viewerId: string, storyId: string): Promise<void> {
    const story = await this.visibility.story(viewerId, storyId);
    if (story.authorId === viewerId) return;
    await this.ctx.db
      .insert(storyViews)
      .values({ storyId, viewerId, createdAt: this.ctx.clock.now() })
      .onConflictDoNothing();
  }

  /** Un voto por persona en la encuesta de una historia activa ajena. */
  async vote(viewerId: string, storyId: string, option: number): Promise<Story> {
    const story = await this.interactive(viewerId, storyId);
    const poll = pollOf(story.stickers);
    if (!poll || option >= poll.options.length) throw new LumenError('VALIDATION_FAILED');
    await this.ctx.db
      .insert(pollVotes)
      .values({ storyId, voterId: viewerId, option, createdAt: this.ctx.clock.now() })
      .onConflictDoNothing();
    return this.get(viewerId, storyId);
  }

  async answer(viewerId: string, storyId: string, text: string): Promise<void> {
    const story = await this.interactive(viewerId, storyId);
    if (!story.stickers.some((s) => s.kind === 'pregunta')) {
      throw new LumenError('VALIDATION_FAILED');
    }
    const sent = await this.ctx.db.$count(
      storyAnswers,
      and(eq(storyAnswers.storyId, storyId), eq(storyAnswers.authorId, viewerId)),
    );
    if (sent >= ANSWERS_MAX) throw new LumenError('RATE_LIMITED');
    await this.ctx.db
      .insert(storyAnswers)
      .values({ id: uuidv7(), storyId, authorId: viewerId, text, createdAt: this.ctx.clock.now() });
  }

  /**
   * Quién la ha visto, votos y respuestas: solo para la autora. Sin las respuestas de cuentas
   * restringidas ni las que llevan una de sus palabras ocultas (SOC-24).
   */
  async insights(authorId: string, storyId: string): Promise<StoryInsights> {
    const story = await this.own(authorId, storyId);
    const unseen = await this.ctx.identity.unseenIds(authorId);
    const silenced = [...unseen, ...(await this.safety.restrictedIds(authorId))];
    const { hiddenWords } = await this.safety.settings(authorId);
    const [views, answers, votes] = await Promise.all([
      this.ctx.db
        .select({ id: storyViews.viewerId })
        .from(storyViews)
        .where(and(eq(storyViews.storyId, storyId), noneOf(storyViews.viewerId, unseen)))
        .orderBy(desc(storyViews.createdAt)),
      this.ctx.db
        .select()
        .from(storyAnswers)
        .where(and(eq(storyAnswers.storyId, storyId), notInArray(storyAnswers.authorId, silenced)))
        .orderBy(desc(storyAnswers.createdAt)),
      this.votes([story]),
    ]);
    const people = new Map(
      (
        await socialCards(this.ctx, [
          ...new Set([...views.map((v) => v.id), ...answers.map((a) => a.authorId)]),
        ])
      ).map((p) => [p.accountId, p]),
    );
    return {
      viewers: views.flatMap((v) => people.get(v.id) ?? []),
      votes: votes.get(storyId) ?? null,
      answers: answers.flatMap((a) => {
        const author = people.get(a.authorId);
        return author && !containsWord(a.text, hiddenWords)
          ? [{ author, text: a.text, at: a.createdAt.toISOString() }]
          : [];
      }),
    };
  }

  async remove(authorId: string, storyId: string): Promise<void> {
    await this.own(authorId, storyId);
    const rows = await this.ctx.db.select().from(media).where(eq(media.storyId, storyId));
    await this.ctx.db.delete(stories).where(eq(stories.id, storyId));
    await this.media.discard(rows);
    // Una destacada sin historias no se ve en ningún sitio ni se podría borrar.
    await this.ctx.db
      .delete(highlights)
      .where(
        and(
          eq(highlights.ownerId, authorId),
          notInArray(
            highlights.id,
            this.ctx.db.select({ id: highlightStories.highlightId }).from(highlightStories),
          ),
        ),
      );
  }

  async purgeExpired(): Promise<number> {
    const before = new Date(this.ctx.clock.now().getTime() - VIEW_RETENTION_MS);
    const gone = await this.ctx.db
      .delete(storyViews)
      .where(lt(storyViews.createdAt, before))
      .returning({ id: storyViews.storyId });
    return gone.length;
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(storyViews).where(eq(storyViews.viewerId, accountId));
    await this.ctx.db.delete(pollVotes).where(eq(pollVotes.voterId, accountId));
    await this.ctx.db.delete(storyAnswers).where(eq(storyAnswers.authorId, accountId));
    await this.ctx.db.delete(stories).where(eq(stories.authorId, accountId));
  }

  /** Completa las filas con autora, foto, si la has visto y la encuesta. */
  async hydrate(viewerId: string, rows: StoryRow[]): Promise<Story[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => r.id);
    const [authors, photos, seen, myVotes, votes] = await Promise.all([
      socialCards(this.ctx, [...new Set(rows.map((r) => r.authorId))], viewerId),
      this.ctx.db.select().from(media).where(inArray(media.storyId, ids)),
      this.ctx.db
        .select({ id: storyViews.storyId })
        .from(storyViews)
        .where(and(eq(storyViews.viewerId, viewerId), inArray(storyViews.storyId, ids))),
      this.ctx.db
        .select({ id: pollVotes.storyId, option: pollVotes.option })
        .from(pollVotes)
        .where(and(eq(pollVotes.voterId, viewerId), inArray(pollVotes.storyId, ids))),
      this.votes(rows),
    ]);
    const authorOf = new Map(authors.map((a) => [a.accountId, a]));
    const photoOf = new Map(photos.map((p) => [p.storyId, p]));
    const seenIds = new Set(seen.map((s) => s.id));
    const votedOf = new Map(myVotes.map((v) => [v.id, v.option]));
    return rows.flatMap((row) => {
      const author = authorOf.get(row.authorId);
      const photo = photoOf.get(row.id);
      if (!author || !photo) return [];
      const own = row.authorId === viewerId;
      const voted = votedOf.get(row.id) ?? null;
      return [
        {
          id: row.id,
          author,
          media: toMedia(photo),
          audience: row.audience,
          stickers: row.stickers,
          createdAt: row.createdAt.toISOString(),
          expiresAt: row.expiresAt.toISOString(),
          seen: own || seenIds.has(row.id),
          own,
          poll: pollOf(row.stickers)
            ? { votes: own || voted !== null ? (votes.get(row.id) ?? null) : null, voted }
            : null,
        },
      ];
    });
  }

  /** Activas de unas autoras que quien mira puede ver, sin bloqueos y respetando el público. */
  private async active(viewerId: string, authorIds: string[], check = true): Promise<StoryRow[]> {
    const unseen = await this.ctx.identity.unseenIds(viewerId);
    const closeTo = this.ctx.db
      .select({ id: bestFriends.ownerId })
      .from(bestFriends)
      .where(eq(bestFriends.friendId, viewerId));
    const rows = await this.ctx.db
      .select()
      .from(stories)
      .where(
        and(
          inArray(stories.authorId, authorIds),
          noneOf(stories.authorId, unseen),
          gt(stories.expiresAt, this.ctx.clock.now()),
          or(isNull(stories.removedAt), eq(stories.authorId, viewerId)),
          or(
            eq(stories.audience, 'todos'),
            eq(stories.authorId, viewerId),
            inArray(stories.authorId, closeTo),
          ),
        ),
      )
      .orderBy(asc(stories.createdAt));
    if (!check) return rows;
    const visible = await Promise.all(
      [...new Set(rows.map((r) => r.authorId))].map(
        async (id) => [id, await this.visibility.canSee(viewerId, id)] as const,
      ),
    );
    const allowed = new Set(visible.filter(([, ok]) => ok).map(([id]) => id));
    return rows.filter((r) => allowed.has(r.authorId));
  }

  /** Votos por opción de las historias con encuesta. */
  private async votes(rows: StoryRow[]): Promise<Map<string, number[]>> {
    const withPoll = rows.filter((r) => pollOf(r.stickers));
    if (!withPoll.length) return new Map();
    const totals = await this.ctx.db
      .select({ id: pollVotes.storyId, option: pollVotes.option, n: count() })
      .from(pollVotes)
      .where(
        inArray(
          pollVotes.storyId,
          withPoll.map((r) => r.id),
        ),
      )
      .groupBy(pollVotes.storyId, pollVotes.option);
    return new Map(
      withPoll.map((row) => {
        const options = pollOf(row.stickers)!.options;
        return [
          row.id,
          options.map((_, i) => totals.find((t) => t.id === row.id && t.option === i)?.n ?? 0),
        ];
      }),
    );
  }

  /** Votar o responder: solo en historias activas y ajenas. */
  private async interactive(viewerId: string, storyId: string): Promise<StoryRow> {
    const story = await this.visibility.story(viewerId, storyId);
    if (story.authorId === viewerId || story.expiresAt <= this.ctx.clock.now()) {
      throw new LumenError('VALIDATION_FAILED');
    }
    return story;
  }

  private async own(authorId: string, storyId: string): Promise<StoryRow> {
    const [row] = await this.ctx.db
      .select()
      .from(stories)
      .where(and(eq(stories.id, storyId), eq(stories.authorId, authorId)));
    if (!row) throw new LumenError('NOT_FOUND');
    return row;
  }

  /** Las menciones deben ser de cuentas activas sin bloqueo; si no, la historia no se publica. */
  private async mentionedIds(authorId: string, stickers: Sticker[]): Promise<string[]> {
    const usernames = stickers.flatMap((s) => (s.kind === 'mencion' ? [s.username] : []));
    const ids = await this.tagging.mentionedIds(authorId, usernames.map((u) => `@${u}`).join(' '));
    if (ids.length !== new Set(usernames).size) throw new LumenError('VALIDATION_FAILED');
    return ids;
  }
}
