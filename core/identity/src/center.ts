import type { CenterSource, Notice } from '@lumen/contracts';
import { and, desc, eq, gt, isNull } from 'drizzle-orm';
import type { IdentityContext } from './context';
import { sessions } from './schema';

const WINDOW_MS = 30 * 24 * 3600_000;
const SESSIONS_MAX = 20;

/**
 * Avisos de seguridad del Núcleo para el centro (TRV-04): sesiones abiertas en otros aparatos
 * después de la de este. Las anteriores no son nuevas para quien acaba de entrar.
 */
export function identityCenterSource(ctx: IdentityContext): CenterSource {
  return {
    topic: 'seguridad',
    async notices({ accountId, sessionId }): Promise<Notice[]> {
      const [mine] = await ctx.db
        .select({ at: sessions.createdAt })
        .from(sessions)
        .where(eq(sessions.id, sessionId));
      const window = new Date(ctx.clock.now().getTime() - WINDOW_MS);
      const since = mine && mine.at > window ? mine.at : window;
      const rows = await ctx.db
        .select({ id: sessions.id, deviceName: sessions.deviceName, at: sessions.createdAt })
        .from(sessions)
        .where(
          and(
            eq(sessions.accountId, accountId),
            isNull(sessions.revokedAt),
            gt(sessions.createdAt, since),
          ),
        )
        .orderBy(desc(sessions.createdAt))
        .limit(SESSIONS_MAX);
      return rows.map((r) => ({
        id: `seguridad.session:${r.id}`,
        topic: 'seguridad',
        kind: 'seguridad.session',
        actors: [],
        others: 0,
        ref: r.id,
        detail: r.deviceName.slice(0, 100),
        at: r.at.toISOString(),
      }));
    },
  };
}
