import {
  noticeOf,
  STORY_MENTION,
  type ActivityItem,
  type CenterSource,
  type HomeItem,
  type Notice,
} from '@lumen/contracts';
import { and, desc, eq, gt, inArray, max } from 'drizzle-orm';
import { PUBLISHED } from './visibility';
import type { ActivityService } from './activity';
import { ACTORS_MAX, socialCards, toPublic } from './cards';
import type { SocialContext } from './context';
import { noneOf } from './queries';
import type { EventService } from './events';
import type { FollowService } from './follows';
import type { SafetyService } from './safety';
import { follows, posts } from './schema';

const RECENT_MS = 24 * 3600_000;
/** Lo que se recuerda un evento cancelado al que se iba. */
const CANCELLED_MS = 7 * 24 * 3600_000;
const REQUESTS_MAX = 20;

/** Un aviso de una sola persona que no sale de la actividad. */
interface Pending {
  kind: 'social.event' | 'social.eventCancelled' | 'social.request';
  ref: string;
  actorId: string;
  at: Date;
}

/** Un elemento de la actividad de Social como aviso del centro, sin el texto de comentarios. */
function toNotice(item: ActivityItem): Notice {
  const base = { topic: 'social' as const, detail: null, at: item.at };
  switch (item.kind) {
    case 'like': {
      return {
        ...base,
        id: `social.like:${item.postId}`,
        kind: 'social.like',
        actors: item.actors.map(toPublic),
        others: item.others,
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
        id: `social.mention:${item.postId ?? item.storyId}:${item.actor.accountId}:${item.at}`,
        kind: 'social.mention',
        actors: [toPublic(item.actor)],
        others: 0,
        ref: item.postId ?? item.storyId,
        detail: item.storyId ? STORY_MENTION : null,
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
  followers: Pick<FollowService, 'pendingRequests'>,
): CenterSource {
  return {
    topic: 'social',

    async notices({ accountId }): Promise<Notice[]> {
      const week = new Date(ctx.clock.now().getTime() - CANCELLED_MS);
      const [items, invitations, cancelled, requests, restricted] = await Promise.all([
        activity.get(accountId),
        events.pendingInvitations(accountId),
        events.cancelledFor(accountId, week),
        followers.pendingRequests(accountId, REQUESTS_MAX),
        safety.restrictedIds(accountId),
      ]);
      const pending: Pending[] = [
        // Invitaciones a eventos sin contestar (SOC-22): el aviso se va al responder.
        ...invitations
          .filter((i) => !restricted.includes(i.actorId))
          .map((i) => ({ kind: 'social.event' as const, ref: i.eventId, ...i })),
        ...cancelled.map((c) => ({ kind: 'social.eventCancelled' as const, ref: c.eventId, ...c })),
        // Solicitudes para seguir una cuenta privada: el aviso se va al aceptar o rechazar.
        // La de alguien restringido no avisa: queda en su lista (SOC-24).
        ...requests
          .filter((r) => !restricted.includes(r.actorId))
          .map((r) => ({ kind: 'social.request' as const, ref: r.actorId, ...r })),
      ];
      const people = await socialCards(ctx, [...new Set(pending.map((p) => p.actorId))], accountId);
      const personOf = new Map(people.map((p) => [p.accountId, p]));
      const waiting = pending.flatMap(({ kind, ref, actorId, at }): Notice[] => {
        const actor = personOf.get(actorId);
        if (!actor) return [];
        return [
          {
            id: `${kind}:${ref}`,
            topic: 'social',
            kind,
            actors: [toPublic(actor)],
            others: 0,
            ref,
            detail: null,
            at: at.toISOString(),
          },
        ];
      });
      const accepted = (items.accepted ?? []).map(({ actor, at }) => ({
        ...noticeOf('social.accepted', actor.accountId, { at: new Date(at) }),
        actors: [toPublic(actor)],
        ref: actor.accountId,
      }));
      return [...items.items.map(toNotice), ...accepted, ...waiting];
    },

    async homeItems({ accountId }): Promise<HomeItem[]> {
      const since = new Date(ctx.clock.now().getTime() - RECENT_MS);
      const unseen = await ctx.identity.unseenIds(accountId);
      const muted = await safety.mutes.ids(accountId);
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
            noneOf(posts.authorId, [...unseen, ...muted]),
            PUBLISHED,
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
