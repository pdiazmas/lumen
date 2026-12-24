import type { ActivityItem, CenterSource, HomeItem, Notice } from '@lumen/contracts';
import { and, desc, eq, gt, inArray, max, notInArray } from 'drizzle-orm';
import type { ActivityService } from './activity';
import { socialCards, toPublic } from './cards';
import type { SocialContext } from './context';
import type { EventService } from './events';
import { shown } from './queries';
import type { SafetyService } from './safety';
import { follows, posts } from './schema';

const RECENT_MS = 24 * 3600_000;
const ACTORS_MAX = 3;

/** Un elemento de la actividad de Social como aviso del centro, sin el texto de comentarios. */
function toNotice(item: ActivityItem): Notice {
  const base = { topic: 'social' as const, detail: null, at: item.at };
  switch (item.kind) {
    case 'like': {
      const actors = item.actors.slice(0, ACTORS_MAX).map(toPublic);
      const others = item.others + item.actors.length - actors.length;
      return {
        ...base,
        id: `social.like:${item.postId}`,
        kind: 'social.like',
        actors,
        others,
        ref: item.postId,
      };
    }
    case 'comment':
    case 'collab':
      return {
        ...base,
        id: `social.${item.kind}:${item.postId}:${item.actor.accountId}:${item.at}`,
        kind: `social.${item.kind}`,
        actors: [toPublic(item.actor)],
        others: 0,
        ref: item.postId,
      };
    case 'mention':
      return {
        ...base,
        id: `social.mention:${item.postId ?? item.storyId}:${item.actor.accountId}`,
        kind: 'social.mention',
        actors: [toPublic(item.actor)],
        others: 0,
        ref: item.postId,
      };
    case 'follow':
      return {
        ...base,
        id: `social.follow:${item.actor.accountId}`,
        kind: 'social.follow',
        actors: [toPublic(item.actor)],
        others: 0,
        ref: item.actor.accountId,
      };
  }
}

/**
 * Lo que Social aporta al centro del Núcleo (TRV-02, TRV-04): su actividad como avisos y, en Inicio,
 * quién de la gente que sigues ha publicado en el último día. Cada petición se calcula de nuevo.
 */
export function socialCenterSource(
  ctx: SocialContext,
  activity: ActivityService,
  events: EventService,
  safety: SafetyService,
): CenterSource {
  return {
    topic: 'social',

    async notices({ accountId }): Promise<Notice[]> {
      const [items, pending, restricted] = await Promise.all([
        activity.get(accountId),
        events.pendingInvitations(accountId),
        safety.restrictedIds(accountId),
      ]);
      const invitations = pending.filter((i) => !restricted.includes(i.hostId));
      const hosts = new Map(
        (
          await socialCards(
            ctx,
            invitations.map((i) => i.hostId),
          )
        ).map((p) => [p.accountId, p]),
      );
      // Invitaciones a eventos sin contestar (SOC-22): el aviso se va al responder.
      const invites = invitations.flatMap(({ eventId, hostId, at }): Notice[] => {
        const host = hosts.get(hostId);
        return host
          ? [
              {
                id: `social.event:${eventId}`,
                topic: 'social',
                kind: 'social.event',
                actors: [toPublic(host)],
                others: 0,
                ref: eventId,
                detail: null,
                at: at.toISOString(),
              },
            ]
          : [];
      });
      return [...items.items.map(toNotice), ...invites];
    },

    async homeItems({ accountId }): Promise<HomeItem[]> {
      const since = new Date(ctx.clock.now().getTime() - RECENT_MS);
      const blocked = await ctx.identity.blockedIds(accountId);
      const followed = ctx.db
        .select({ id: follows.followeeId })
        .from(follows)
        .where(and(eq(follows.followerId, accountId), eq(follows.status, 'following')));
      const authors = await ctx.db
        .select({ id: posts.authorId, at: max(posts.createdAt) })
        .from(posts)
        .where(
          and(
            inArray(posts.authorId, followed),
            notInArray(posts.authorId, blocked),
            shown(),
            gt(posts.createdAt, since),
          ),
        )
        .groupBy(posts.authorId)
        .orderBy(desc(max(posts.createdAt)));
      const [latest] = authors;
      if (!latest?.at) return [];
      const people = await socialCards(
        ctx,
        authors.slice(0, ACTORS_MAX).map((a) => a.id),
      );
      return [
        {
          topic: 'social',
          kind: 'social.posts',
          actors: people.map(toPublic),
          count: authors.length,
          at: latest.at.toISOString(),
        },
      ];
    },
  };
}
