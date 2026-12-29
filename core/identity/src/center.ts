import { noticeOf, type CenterSource, type Notice } from '@lumen/contracts';
import { and, desc, eq, gt, inArray, notExists } from 'drizzle-orm';
import { waitingFor } from './approvals';
import type { IdentityContext } from './context';
import { recoveries, sessions, verifications } from './schema';

const WINDOW_MS = 30 * 24 * 3600_000;
const SESSIONS_MAX = 20;

/**
 * Avisos de seguridad del Núcleo para el centro (TRV-04): lo que decidió el equipo de su verificación
 * y las sesiones que se han abierto en otros aparatos después de la de este, aunque ya estén
 * cerradas: quien entra en una cuenta ajena y sale deja rastro. Las anteriores no son nuevas para
 * quien acaba de entrar.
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
        .select({
          id: sessions.id,
          deviceName: sessions.deviceName,
          at: sessions.createdAt,
          closedAt: sessions.revokedAt,
        })
        .from(sessions)
        .where(and(eq(sessions.accountId, accountId), gt(sessions.createdAt, since)))
        .orderBy(desc(sessions.createdAt))
        .limit(SESSIONS_MAX);
      const reviewed = await lastReview(ctx, accountId, window);
      const asked = await waitingFor(ctx, { accountId, sessionId });
      return [
        ...asked.map(({ id, deviceName, createdAt }) =>
          noticeOf('seguridad.approval', id, { at: createdAt, detail: deviceName }),
        ),
        ...rows.map((r) => ({
          id: `seguridad.session:${r.id}`,
          topic: 'seguridad' as const,
          kind: 'seguridad.session' as const,
          actors: [],
          others: 0,
          // Una sesión cerrada ya no está en la lista: el aviso lleva a Seguridad.
          ref: r.closedAt ? null : r.id,
          detail: r.deviceName.slice(0, 100),
          at: r.at.toISOString(),
        })),
        ...reviewed.map(({ id, status, at }) => ({
          id: `seguridad.verificacion:${id}`,
          topic: 'seguridad' as const,
          kind: 'seguridad.verificacion' as const,
          actors: [],
          others: 0,
          ref: null,
          detail: status,
          at: at!.toISOString(),
        })),
      ];
    },
  };
}

/** Solo la última, y si la decidió el equipo: la que se repitió ya no dice nada. Las de una recuperación tienen su propio aviso. */
async function lastReview(ctx: IdentityContext, accountId: string, since: Date) {
  const decided = await ctx.db
    .select({
      id: verifications.id,
      status: verifications.status,
      at: verifications.reviewedAt,
    })
    .from(verifications)
    .where(
      and(
        eq(verifications.accountId, accountId),
        eq(verifications.purpose, 'identity'),
        inArray(verifications.status, ['approved', 'rejected']),
        gt(verifications.completedAt, since),
        notExists(
          ctx.db.select().from(recoveries).where(eq(recoveries.verificationId, verifications.id)),
        ),
      ),
    )
    .orderBy(desc(verifications.completedAt))
    .limit(1);
  return decided.filter(({ at }) => at !== null);
}
