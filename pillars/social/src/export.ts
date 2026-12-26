import { collectExport, type CopyCoverage, type ExportRow } from '@lumen/contracts';
import { eq, getTableName } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { SocialContext } from './context';
import * as s from './schema';

/** Tablas con datos de la cuenta y la columna que dice de quién son. */
const OWN: Record<string, [PgTable, PgColumn]> = {
  profile: [s.profiles, s.profiles.accountId],
  posts: [s.posts, s.posts.authorId],
  comments: [s.comments, s.comments.authorId],
  stories: [s.stories, s.stories.authorId],
  storyAnswers: [s.storyAnswers, s.storyAnswers.authorId],
  highlights: [s.highlights, s.highlights.ownerId],
  media: [s.media, s.media.ownerId],
  following: [s.follows, s.follows.followerId],
  followers: [s.follows, s.follows.followeeId],
  bestFriends: [s.bestFriends, s.bestFriends.ownerId],
  likes: [s.likes, s.likes.accountId],
  commentLikes: [s.commentLikes, s.commentLikes.accountId],
  collections: [s.collections, s.collections.ownerId],
  saves: [s.saves, s.saves.accountId],
  views: [s.postViews, s.postViews.viewerId],
  ads: [s.ads, s.ads.ownerId],
  adViews: [s.adViews, s.adViews.viewerId],
  hashtagFollows: [s.hashtagFollows, s.hashtagFollows.accountId],
  storyViews: [s.storyViews, s.storyViews.viewerId],
  mentionsReceived: [s.mentions, s.mentions.accountId],
  mentionsMade: [s.mentions, s.mentions.actorId],
  pollVotes: [s.pollVotes, s.pollVotes.voterId],
  reposts: [s.reposts, s.reposts.accountId],
  collaborations: [s.postCollaborators, s.postCollaborators.accountId],
  events: [s.events, s.events.hostId],
  eventInvitations: [s.eventGuests, s.eventGuests.accountId],
  eventContributions: [s.eventContributions, s.eventContributions.accountId],
  restricted: [s.restricted, s.restricted.ownerId],
  settings: [s.safety, s.safety.accountId],
  reports: [s.reports, s.reports.reporterId],
};

export const SOCIAL_COPY: CopyCoverage = {
  included: Object.values(OWN).map(([table]) => getTableName(table)),
  omitted: {
    post_tags: 'etiquetas del texto, que ya va en la publicación',
    highlight_stories: 'qué historias hay en cada destacada: van las historias y las destacadas',
  },
};

/** Todo lo de una cuenta en Social para la copia de sus datos (NUC-17, RGPD art. 15 y 20). */
export async function exportSocialAccount(
  ctx: SocialContext,
  accountId: string,
): Promise<Record<string, ExportRow[]>> {
  const data = await collectExport(OWN, ([table, owner]) =>
    ctx.db.select().from(table).where(eq(owner, accountId)),
  );
  // Que otra persona haya ocultado un comentario suyo es cosa de esa persona, no un dato propio.
  return { ...data, comments: data.comments!.map(({ hidden: _, ...comment }) => comment) };
}
