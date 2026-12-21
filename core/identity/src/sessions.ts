import { LumenError, type DeviceInfo, type Session, type SessionTokens } from '@lumen/contracts';
import { randomToken, uuidv7 } from '@lumen/crypto';
import { and, eq, gt, isNull, ne } from 'drizzle-orm';
import { addSeconds, type IdentityContext } from './context';
import { accounts, sessions, sessionTokens } from './schema';
import { digestOf } from './sealing';

export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_SECONDS = 30 * 24 * 3600;

export interface Principal {
  accountId: string;
  sessionId: string;
  /** Cuenta congelada (NUC-25): solo puede usar las rutas que permiten reactivarla. */
  frozen?: boolean;
}

/**
 * Sesiones por dispositivo con tokens opacos de vida corta y refresco rotatorio (SEC-09, NUC-11, NUC-13).
 * Reutilizar un token de refresco ya usado revoca la sesión entera: es señal de robo.
 */
export class SessionService {
  constructor(private readonly ctx: IdentityContext) {}

  async open(accountId: string, device: DeviceInfo): Promise<SessionTokens> {
    const [account] = await this.ctx.db
      .select({ moderation: accounts.moderation })
      .from(accounts)
      .where(eq(accounts.id, accountId));
    if (account?.moderation === 'cerrada') throw new LumenError('FORBIDDEN');
    const now = this.ctx.clock.now();
    const id = uuidv7(now.getTime());
    await this.ctx.db.insert(sessions).values({
      id,
      accountId,
      deviceName: device.name,
      platform: device.platform,
      createdAt: now,
      lastSeenAt: now,
    });
    return this.issueTokens(id, now);
  }

  async authenticate(accessToken: string): Promise<Principal | null> {
    const now = this.ctx.clock.now();
    const [row] = await this.ctx.db
      .select({
        sessionId: sessions.id,
        accountId: sessions.accountId,
        status: accounts.status,
        moderation: accounts.moderation,
      })
      .from(sessionTokens)
      .innerJoin(sessions, eq(sessions.id, sessionTokens.sessionId))
      .innerJoin(accounts, eq(accounts.id, sessions.accountId))
      .where(
        and(
          eq(sessionTokens.digest, this.digest(accessToken)),
          eq(sessionTokens.kind, 'access'),
          gt(sessionTokens.expiresAt, now),
          isNull(sessions.revokedAt),
        ),
      );
    if (!row || row.moderation === 'cerrada') return null;
    return { sessionId: row.sessionId, accountId: row.accountId, frozen: row.status === 'frozen' };
  }

  /**
   * Cambia el token de refresco por uno nuevo (SEC-10). Se marca como usado en una sola sentencia,
   * así que dos peticiones a la vez con el mismo token no pueden ganar las dos: la segunda cuenta
   * como reutilización y cierra la sesión.
   */
  async refresh(refreshToken: string): Promise<SessionTokens> {
    const now = this.ctx.clock.now();
    const digest = this.digest(refreshToken);
    const [claimed] = await this.ctx.db
      .update(sessionTokens)
      .set({ usedAt: now })
      .where(
        and(
          eq(sessionTokens.digest, digest),
          eq(sessionTokens.kind, 'refresh'),
          isNull(sessionTokens.usedAt),
        ),
      )
      .returning();
    if (!claimed) {
      const [reused] = await this.ctx.db
        .select({ sessionId: sessionTokens.sessionId })
        .from(sessionTokens)
        .where(and(eq(sessionTokens.digest, digest), eq(sessionTokens.kind, 'refresh')));
      if (reused) await this.revoke(reused.sessionId);
      throw new LumenError('UNAUTHENTICATED');
    }
    const [session] = await this.ctx.db
      .select()
      .from(sessions)
      .where(and(eq(sessions.id, claimed.sessionId), isNull(sessions.revokedAt)));
    if (!session || claimed.expiresAt <= now) throw new LumenError('UNAUTHENTICATED');

    await this.ctx.db.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.id, session.id));
    return this.issueTokens(session.id, now);
  }

  async list(principal: Principal): Promise<Session[]> {
    const rows = await this.ctx.db
      .select()
      .from(sessions)
      .where(and(eq(sessions.accountId, principal.accountId), isNull(sessions.revokedAt)));
    return rows.map((s) => ({
      id: s.id,
      deviceName: s.deviceName,
      platform: s.platform as Session['platform'],
      createdAt: s.createdAt.toISOString(),
      lastSeenAt: s.lastSeenAt.toISOString(),
      current: s.id === principal.sessionId,
    }));
  }

  /** Cierra una sesión del propio usuario. Las de otros no existen para él (404). */
  async close(principal: Principal, sessionId: string): Promise<void> {
    const closed = await this.ctx.db
      .update(sessions)
      .set({ revokedAt: this.ctx.clock.now() })
      .where(
        and(
          eq(sessions.id, sessionId),
          eq(sessions.accountId, principal.accountId),
          isNull(sessions.revokedAt),
        ),
      )
      .returning({ id: sessions.id });
    if (closed.length === 0) throw new LumenError('NOT_FOUND');
  }

  /** «Cerrar todas las demás»: deja abierta solo la sesión actual. */
  async closeOthers(principal: Principal): Promise<void> {
    await this.ctx.db
      .update(sessions)
      .set({ revokedAt: this.ctx.clock.now() })
      .where(
        and(
          eq(sessions.accountId, principal.accountId),
          ne(sessions.id, principal.sessionId),
          isNull(sessions.revokedAt),
        ),
      );
  }

  /** Ids de las sesiones abiertas: la mensajería solo entrega a sus dispositivos. */
  async openIds(accountId: string): Promise<string[]> {
    const rows = await this.ctx.db
      .select({ id: sessions.id })
      .from(sessions)
      .where(and(eq(sessions.accountId, accountId), isNull(sessions.revokedAt)));
    return rows.map((r) => r.id);
  }

  /** Cierra todas las sesiones de una cuenta (bloqueo de emergencia, borrado). */
  async closeAll(accountId: string): Promise<void> {
    await this.ctx.db
      .update(sessions)
      .set({ revokedAt: this.ctx.clock.now() })
      .where(and(eq(sessions.accountId, accountId), isNull(sessions.revokedAt)));
  }

  private async revoke(sessionId: string) {
    await this.ctx.db
      .update(sessions)
      .set({ revokedAt: this.ctx.clock.now() })
      .where(eq(sessions.id, sessionId));
  }

  private async issueTokens(sessionId: string, now: Date): Promise<SessionTokens> {
    const accessToken = randomToken();
    const refreshToken = randomToken();
    const accessExpiresAt = addSeconds(now, ACCESS_TTL_SECONDS);
    const refreshExpiresAt = addSeconds(now, REFRESH_TTL_SECONDS);
    await this.ctx.db.insert(sessionTokens).values([
      { digest: this.digest(accessToken), sessionId, kind: 'access', expiresAt: accessExpiresAt },
      {
        digest: this.digest(refreshToken),
        sessionId,
        kind: 'refresh',
        expiresAt: refreshExpiresAt,
      },
    ]);
    return {
      accessToken,
      accessExpiresAt: accessExpiresAt.toISOString(),
      refreshToken,
      refreshExpiresAt: refreshExpiresAt.toISOString(),
    };
  }

  private digest(token: string) {
    return digestOf(this.ctx.keys, 'session-token', token);
  }
}
