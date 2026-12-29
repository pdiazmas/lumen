import type { Locale, PushToken } from '@lumen/contracts';
import { and, eq, isNull, ne } from 'drizzle-orm';
import type { IdentityContext } from './context';
import { pushTokens, sessions } from './schema';
import type { Principal } from './sessions';

export interface PushTarget {
  sessionId: string;
  accountId: string;
  token: string;
  language: Locale;
  /** De cuándo es el último aviso que se le mandó. */
  noticedAt: Date;
}

/** A qué móviles se mandan avisos con la app cerrada (NUC-16): uno por sesión, mientras siga abierta. */
export class PushTokenService {
  constructor(private readonly ctx: IdentityContext) {}

  async register(me: Principal, { token, language }: PushToken): Promise<void> {
    const now = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      // Un móvil que cambia de cuenta deja de recibir los avisos de la anterior.
      await tx
        .delete(pushTokens)
        .where(and(eq(pushTokens.token, token), ne(pushTokens.sessionId, me.sessionId)));
      await tx
        .insert(pushTokens)
        .values({ sessionId: me.sessionId, token, language, noticedAt: now })
        .onConflictDoUpdate({ target: pushTokens.sessionId, set: { token, language } });
    });
  }

  /** Las sesiones abiertas que reciben avisos, o solo una. */
  async targets(sessionId?: string): Promise<PushTarget[]> {
    return this.ctx.db
      .select({
        sessionId: pushTokens.sessionId,
        accountId: sessions.accountId,
        token: pushTokens.token,
        language: pushTokens.language,
        noticedAt: pushTokens.noticedAt,
      })
      .from(pushTokens)
      .innerJoin(sessions, eq(sessions.id, pushTokens.sessionId))
      .where(
        and(
          isNull(sessions.revokedAt),
          sessionId === undefined ? undefined : eq(pushTokens.sessionId, sessionId),
        ),
      );
  }

  async noticed(sessionId: string, at: Date): Promise<void> {
    await this.ctx.db
      .update(pushTokens)
      .set({ noticedAt: at })
      .where(eq(pushTokens.sessionId, sessionId));
  }

  /** La app se ha quitado de ese móvil, o la persona ya no quiere avisos. */
  async forget(sessionId: string): Promise<void> {
    await this.ctx.db.delete(pushTokens).where(eq(pushTokens.sessionId, sessionId));
  }
}
