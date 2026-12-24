import type { Activity, ActivityItem, SocialCard } from '@lumen/contracts';
import { and, desc, eq, gt, inArray, isNull, ne, notInArray, or } from 'drizzle-orm';
import { socialCards } from './cards';
import type { SocialContext } from './context';
import type { CollaborationService } from './collaborations';
import type { FollowService } from './follows';
import type { SafetyService } from './safety';
import { comments, follows, likes, media, mentions, posts, stories } from './schema';
import type { StoryRow, Visibility } from './visibility';

const WINDOW_MS = 30 * 24 * 3600_000;
const ITEMS_MAX = 100;
const SNIPPET = 120;

const snippet = (text: string) => (text.length > SNIPPET ? `${text.slice(0, SNIPPET)}…` : text);

/**
 * Actividad: solicitudes, me gusta, comentarios, menciones y seguidores nuevos (m-soc-actividad). De
 * las cuentas bloqueadas o restringidas no llega ningún aviso (SOC-24).
 */
export class ActivityService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly follows: FollowService,
    private readonly collaborations: CollaborationService,
    private readonly visibility: Visibility,
    private readonly safety: SafetyService,
  ) {}

  async get(me: string): Promise<Activity> {
    const since = new Date(this.ctx.clock.now().getTime() - WINDOW_MS);
    const muted = [
      ...(await this.ctx.identity.blockedIds(me)),
      ...(await this.safety.restrictedIds(me)),
    ];
    const visiblePost = await this.visibility.postFilter(me);
    const [requests, likeRows, commentRows, mentionRows, followRows, collabRows] =
      await Promise.all([
        this.follows.requests(me),
        this.ctx.db
          .select({ postId: likes.postId, actorId: likes.accountId, at: likes.createdAt })
          .from(likes)
          .innerJoin(posts, eq(posts.id, likes.postId))
          .where(
            and(
              eq(posts.authorId, me),
              ne(likes.accountId, me),
              notInArray(likes.accountId, muted),
              gt(likes.createdAt, since),
            ),
          )
          .orderBy(desc(likes.createdAt))
          .limit(ITEMS_MAX * 10),
        this.ctx.db
          .select({
            postId: comments.postId,
            actorId: comments.authorId,
            text: comments.body,
            at: comments.createdAt,
          })
          .from(comments)
          .innerJoin(posts, eq(posts.id, comments.postId))
          .where(
            and(
              eq(posts.authorId, me),
              ne(comments.authorId, me),
              eq(comments.hidden, false),
              isNull(comments.removedAt),
              notInArray(comments.authorId, muted),
              gt(comments.createdAt, since),
            ),
          )
          .orderBy(desc(comments.createdAt))
          .limit(ITEMS_MAX),
        this.ctx.db
          .select({
            postId: mentions.postId,
            story: stories,
            actorId: mentions.actorId,
            caption: posts.caption,
            comment: comments.body,
            commentId: mentions.commentId,
            postAuthorId: posts.authorId,
            at: mentions.createdAt,
          })
          .from(mentions)
          .leftJoin(posts, eq(posts.id, mentions.postId))
          .leftJoin(comments, eq(comments.id, mentions.commentId))
          .leftJoin(stories, eq(stories.id, mentions.storyId))
          .where(
            and(
              eq(mentions.accountId, me),
              notInArray(mentions.actorId, muted),
              or(isNull(mentions.postId), visiblePost),
              or(
                isNull(mentions.commentId),
                and(eq(comments.hidden, false), isNull(comments.removedAt)),
              ),
              gt(mentions.createdAt, since),
            ),
          )
          .orderBy(desc(mentions.createdAt))
          .limit(ITEMS_MAX),
        this.ctx.db
          .select({ actorId: follows.followerId, at: follows.createdAt })
          .from(follows)
          .where(
            and(
              eq(follows.followeeId, me),
              eq(follows.status, 'following'),
              notInArray(follows.followerId, muted),
              gt(follows.createdAt, since),
            ),
          )
          .orderBy(desc(follows.createdAt))
          .limit(ITEMS_MAX),
        this.collaborations.pending(me, since),
      ]);
    const invites = collabRows.filter((r) => !muted.includes(r.actorId));
    const mentioned = await this.reachable(me, mentionRows);
    const actorIds = [
      ...new Set([...likeRows, ...commentRows, ...mentioned, ...invites].map((r) => r.actorId)),
    ];
    const actors = new Map((await socialCards(this.ctx, actorIds)).map((p) => [p.accountId, p]));
    const people = new Map(
      (
        await this.follows.people(
          me,
          followRows.map((r) => r.actorId),
        )
      ).map((p) => [p.accountId, p]),
    );
    const items: ActivityItem[] = [
      ...(await this.likeItems(likeRows, actors)),
      ...commentRows.flatMap((r) => {
        const actor = actors.get(r.actorId);
        return actor
          ? [
              {
                kind: 'comment' as const,
                postId: r.postId,
                actor,
                text: snippet(r.text),
                at: iso(r.at),
              },
            ]
          : [];
      }),
      // Una mención dentro de un comentario a mi publicación ya sale como comentario.
      ...mentioned
        .filter((r) => !(r.commentId && r.postAuthorId === me))
        .flatMap((r) => {
          const actor = actors.get(r.actorId);
          const text = snippet(r.comment ?? r.caption ?? '');
          const { postId } = r;
          const storyId = r.story?.id ?? null;
          return actor
            ? [{ kind: 'mention' as const, postId, storyId, actor, text, at: iso(r.at) }]
            : [];
        }),
      ...followRows.flatMap((r) => {
        const actor = people.get(r.actorId);
        return actor ? [{ kind: 'follow' as const, actor, at: iso(r.at) }] : [];
      }),
      ...(await this.collabItems(invites, actors)),
    ];
    items.sort((a, b) => b.at.localeCompare(a.at));
    return { requests: requests.people, items: items.slice(0, ITEMS_MAX) };
  }

  /** Menciones que llevan a algo que quien mira aún puede abrir: las de historias caducan con ellas. */
  private async reachable<T extends { story: StoryRow | null }>(me: string, rows: T[]) {
    const open = await Promise.all(
      rows.map(({ story }) => !story || this.visibility.canSeeStory(me, story)),
    );
    return rows.filter((_, i) => open[i]);
  }

  /** Los me gusta se agrupan por publicación: «A Laia y 12 más les gusta tu foto». */
  private async likeItems(
    rows: { postId: string; actorId: string; at: Date }[],
    actors: Map<string, SocialCard>,
  ): Promise<ActivityItem[]> {
    const byPost = new Map<string, { actors: SocialCard[]; at: Date }>();
    for (const row of rows) {
      const actor = actors.get(row.actorId);
      if (!actor) continue;
      const group = byPost.get(row.postId) ?? { actors: [], at: row.at };
      group.actors.push(actor);
      byPost.set(row.postId, group);
    }
    const coverOf = await this.covers([...byPost.keys()]);
    return [...byPost].map(([postId, group]) => ({
      kind: 'like' as const,
      postId,
      cover: coverOf.get(postId) ?? null,
      actors: group.actors.slice(0, 1),
      others: group.actors.length - 1,
      at: iso(group.at),
    }));
  }

  /** Invitaciones a ser coautora (SOC-16). */
  private async collabItems(
    rows: { postId: string; actorId: string; at: Date }[],
    actors: Map<string, SocialCard>,
  ): Promise<ActivityItem[]> {
    const coverOf = await this.covers(rows.map((r) => r.postId));
    return rows.flatMap((r) => {
      const actor = actors.get(r.actorId);
      const cover = coverOf.get(r.postId) ?? null;
      return actor
        ? [{ kind: 'collab' as const, postId: r.postId, cover, actor, at: iso(r.at) }]
        : [];
    });
  }

  private async covers(postIds: string[]): Promise<Map<string, string>> {
    if (!postIds.length) return new Map();
    const rows = await this.ctx.db
      .select({ postId: media.postId, id: media.id })
      .from(media)
      .where(and(inArray(media.postId, postIds), eq(media.position, 0)));
    return new Map(rows.flatMap((c) => (c.postId ? [[c.postId, c.id] as const] : [])));
  }
}

const iso = (date: Date) => date.toISOString();
