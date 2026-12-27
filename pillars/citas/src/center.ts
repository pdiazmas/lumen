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
 * no salen de Citas: el Núcleo los pide al abrir el centro y no los guarda (D-93). Un like recibido
 * no dice de quién es: sin match no se enseña la cuenta, y con plan se ve en «Te han dado like».
 */
export function citasCenterSource(
  ctx: CitasContext,
  profiles: ProfileService,
  matches: MatchService,
): CenterSource {
  const activity = async (accountId: string, which: 'recent' | 'announced') => {
    const profile = await profiles.row(accountId);
    if (!profile) return null;
    const [recent, waiting] = await Promise.all([
      matches[which](accountId),
      // Apagar Citas es pausarla: no se anuncia nada nuevo de quien no quiere estar.
      // Todos, no los que caben en la lista: el número es el de Matches, y uno nuevo siempre avisa.
      profile.paused ? [] : matches.admirers(accountId),
    ]);
    const dates = waiting.map(({ like }) => like.createdAt.toISOString()).sort();
    const likes = { count: waiting.length, latestAt: dates.at(-1) };
    return { matches: recent, likes, paused: profile.paused };
  };

  return {
    topic: 'citas',

    async notices({ accountId }): Promise<Notice[]> {
      const found = await activity(accountId, 'announced');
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
      const { count, latestAt } = found.likes;
      if (!latestAt) return matchNotices;
      const likeNotice: Notice = {
        id: `citas.like:${latestAt}`,
        topic: 'citas',
        kind: 'citas.like',
        actors: [],
        others: count,
        ref: null,
        detail: null,
        at: latestAt,
      };
      return [likeNotice, ...matchNotices];
    },

    async homeItems({ accountId }): Promise<HomeItem[]> {
      const found = await activity(accountId, 'recent');
      if (!found || found.paused) return [];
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
      const { count, latestAt } = found.likes;
      if (latestAt) {
        items.push({
          topic: 'citas',
          kind: 'citas.likes',
          actors: [],
          count,
          at: latestAt,
        });
      }
      return items;
    },
  };
}
