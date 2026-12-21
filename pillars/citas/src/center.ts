import type { CenterSource, HomeItem, Notice, PublicProfile } from '@lumen/contracts';
import type { CitasContext } from './context';
import type { MatchService } from './matches';
import type { ProfileService } from './profiles';

const RECENT_MS = 7 * 24 * 3600_000;
const ACTORS_MAX = 3;

const toPublic = ({ accountId, username, displayName, verified }: PublicProfile) => ({
  accountId,
  username,
  displayName,
  verified,
});

/**
 * Lo que Citas aporta al centro del Núcleo (TRV-02, TRV-04): matches y likes recibidos. Los datos
 * no salen de Citas: el Núcleo los pide al abrir el centro y no los guarda (D-93). Sin plan, un
 * like recibido no dice de quién es, igual que en «Te han dado like» (CIT-09).
 */
export function citasCenterSource(
  ctx: CitasContext,
  profiles: ProfileService,
  matches: MatchService,
): CenterSource {
  const activity = async (accountId: string) => {
    if (!(await profiles.row(accountId))) return null;
    const [list, received] = await Promise.all([
      matches.list(accountId),
      matches.received(accountId),
    ]);
    return { matches: list.matches, likes: received.likes };
  };

  return {
    topic: 'citas',

    async notices({ accountId }): Promise<Notice[]> {
      const found = await activity(accountId);
      if (!found) return [];
      const matchNotices: Notice[] = found.matches.map((m) => ({
        id: `citas.match:${m.profile.accountId}`,
        topic: 'citas',
        kind: 'citas.match',
        actors: [toPublic(m.profile)],
        others: 0,
        ref: m.profile.accountId,
        detail: null,
        at: m.matchedAt,
      }));
      const [latest] = found.likes;
      if (!latest) return matchNotices;
      const actors = found.likes.flatMap((l) => (l.profile ? [toPublic(l.profile)] : []));
      const shown = actors.slice(0, ACTORS_MAX);
      const likeNotice: Notice = {
        id: `citas.like:${latest.likedAt}`,
        topic: 'citas',
        kind: 'citas.like',
        actors: shown,
        others: found.likes.length - shown.length,
        ref: null,
        detail: null,
        at: latest.likedAt,
      };
      return [likeNotice, ...matchNotices];
    },

    async homeItems({ accountId }): Promise<HomeItem[]> {
      const found = await activity(accountId);
      if (!found) return [];
      const since = new Date(ctx.clock.now().getTime() - RECENT_MS).toISOString();
      const recent = found.matches.filter((m) => m.matchedAt > since);
      const items: HomeItem[] = [];
      if (recent.length) {
        items.push({
          topic: 'citas',
          kind: 'citas.matches',
          actors: recent.slice(0, ACTORS_MAX).map((m) => toPublic(m.profile)),
          count: recent.length,
          at: recent[0]!.matchedAt,
        });
      }
      if (found.likes.length) {
        items.push({
          topic: 'citas',
          kind: 'citas.likes',
          actors: [],
          count: found.likes.length,
          at: found.likes[0]!.likedAt,
        });
      }
      return items;
    },
  };
}
