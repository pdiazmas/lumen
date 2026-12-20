import type { Activity, ActivityItem, PublicProfile } from '@lumen/contracts';
import { and, desc, eq, gt, inArray, ne, notInArray } from 'drizzle-orm';
import type { SocialContext } from './context';
import type { FollowService } from './follows';
import { comments, follows, likes, media, mentions, posts } from './schema';

const WINDOW_MS = 30 * 24 * 3600_000;
const ITEMS_MAX = 100;
const SNIPPET = 120;

const snippet = (text: string) => (text.length > SNIPPET ? `${text.slice(0, SNIPPET)}…` : text);

/** Actividad: solicitudes, me gusta, comentarios, menciones y seguidores nuevos (m-soc-actividad). */
export class ActivityService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly follows: FollowService,
  ) {}

  async get(me: string): Promise<Activity> {
    const since = new Date(this.ctx.clock.now().getTime() - WINDOW_MS);
    const blocked = await this.ctx.identity.blockedIds(me);
    const [requests, likeRows, commentRows, mentionRows, followRows] = await Promise.all([
      this.follows.requests(me),
      this.ctx.db
        .select({ postId: likes.postId, actorId: likes.accountId, at: likes.createdAt })
        .from(likes)
        .innerJoin(posts, eq(posts.id, likes.postId))
        .where(
          and(
            eq(posts.authorId, me),
            ne(likes.accountId, me),
            notInArray(likes.accountId, blocked),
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
            notInArray(comments.authorId, blocked),
            gt(comments.createdAt, since),
          ),
        )
        .orderBy(desc(comments.createdAt))
        .limit(ITEMS_MAX),
      this.ctx.db
        .select({
          postId: mentions.postId,
          storyId: mentions.storyId,
          actorId: mentions.actorId,
          caption: posts.caption,
          comment: comments.body,
          at: mentions.createdAt,
        })
        .from(mentions)
        .leftJoin(posts, eq(posts.id, mentions.postId))
        .leftJoin(comments, eq(comments.id, mentions.commentId))
        .where(
          and(
            eq(mentions.accountId, me),
            notInArray(mentions.actorId, blocked),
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
            notInArray(follows.followerId, blocked),
            gt(follows.createdAt, since),
          ),
        )
        .orderBy(desc(follows.createdAt))
        .limit(ITEMS_MAX),
    ]);
    const actorIds = [
      ...new Set([...likeRows, ...commentRows, ...mentionRows].map((r) => r.actorId)),
    ];
    const actors = new Map(
      (await this.ctx.identity.profiles(actorIds)).map((p) => [p.accountId, p]),
    );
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
      ...mentionRows.flatMap((r) => {
        const actor = actors.get(r.actorId);
        const text = snippet(r.comment ?? r.caption ?? '');
        const { postId, storyId } = r;
        return actor
          ? [{ kind: 'mention' as const, postId, storyId, actor, text, at: iso(r.at) }]
          : [];
      }),
      ...followRows.flatMap((r) => {
        const actor = people.get(r.actorId);
        return actor ? [{ kind: 'follow' as const, actor, at: iso(r.at) }] : [];
      }),
    ];
    items.sort((a, b) => b.at.localeCompare(a.at));
    return { requests: requests.people, items: items.slice(0, ITEMS_MAX) };
  }

  /** Los me gusta se agrupan por publicación: «A Laia y 12 más les gusta tu foto». */
  private async likeItems(
    rows: { postId: string; actorId: string; at: Date }[],
    actors: Map<string, PublicProfile>,
  ): Promise<ActivityItem[]> {
    const byPost = new Map<string, { actors: PublicProfile[]; at: Date }>();
    for (const row of rows) {
      const actor = actors.get(row.actorId);
      if (!actor) continue;
      const group = byPost.get(row.postId) ?? { actors: [], at: row.at };
      group.actors.push(actor);
      byPost.set(row.postId, group);
    }
    if (!byPost.size) return [];
    const covers = await this.ctx.db
      .select({ postId: media.postId, id: media.id })
      .from(media)
      .where(and(inArray(media.postId, [...byPost.keys()]), eq(media.position, 0)));
    const coverOf = new Map(covers.map((c) => [c.postId, c.id]));
    return [...byPost].map(([postId, group]) => ({
      kind: 'like' as const,
      postId,
      cover: coverOf.get(postId) ?? null,
      actors: group.actors.slice(0, 1),
      others: group.actors.length - 1,
      at: iso(group.at),
    }));
  }
}

const iso = (date: Date) => date.toISOString();
