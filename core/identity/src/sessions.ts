import { LumenError, type DeviceInfo, type Session, type SessionTokens } from '@lumen/contracts';
import { randomToken, uuidv7 } from '@lumen/crypto';
import { and, eq, gt, isNull, ne } from 'drizzle-orm';
import { addSeconds, type IdentityContext } from './context';
import { lockAccount, type IdentityTx } from './db';
import { accounts, sessions, sessionTokens } from './schema';
import { digestOf } from './sealing';

export const ACCESS_TTL_SECONDS = 15 * 60;
export const REFRESH_TTL_SECONDS = 30 * 24 * 3600;
/**
 * Lo que se guarda un refresco ya usado para reconocer que alguien lo repite y cerrar la sesión.
 * Después solo se rechaza: con uno cada cuarto de hora de uso, treinta días llenaban la base (GRA-04).
 */
const USED_REFRESH_TTL_SECONDS = 7 * 24 * 3600;
/**
 * Margen para repetir un refresco cuya respuesta se perdió por el camino (ROB-20). Se vuelve a
 * atender anulando lo que se entregó la primera vez, así que sigue habiendo una sola cadena de
 * tokens viva. Pasado el margen se atiende solo si nadie ha usado nada de lo que se entregó, ni el
 * acceso ni el refresco: si lo han usado, la respuesta llegó y quien repite es otra persona, así
 * que la sesión se cierra (SEC-10, D-224).
 */
export const REFRESH_RETRY_SECONDS = 60;
const VOIDED_AT = new Date(0);

/**
 * Marca de una sesión abierta desde el móvil (D-290): quien tiene ese móvil desbloqueado no ha
 * probado que lea el correo ni que sepa la contraseña. Para lo delicado, la primera vez hace falta
 * un código; después ya puede confirmarse desde el móvil.
 */
export const UNPROVEN_AT = new Date(0);

export interface Principal {
  accountId: string;
  sessionId: string;
  /** Cuenta congelada (NUC-25): solo puede usar las rutas que permiten reactivarla. */
  frozen?: boolean;
  /** Cuenta cerrada por moderación: solo ve el motivo, reclama, y se lleva o borra sus datos. */
  closed?: boolean;
}

/** Lo que se hace desde una sesión que otra petición ha podido cerrar entretanto. */
export async function assertOpen(tx: IdentityTx, sessionId: string): Promise<void> {
  const [open] = await tx
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)));
  if (!open) throw new LumenError('UNAUTHENTICATED');
}

/**
 * Sesiones por dispositivo con tokens opacos de vida corta y refresco rotatorio (SEC-09, NUC-11, NUC-13).
 * Reutilizar un token de refresco ya usado revoca la sesión entera: es señal de robo.
 */
export class SessionService {
  /** A quién se le dice que una cuenta tiene menos sesiones abiertas: al canal de avisos en directo. */
  onClosed: (accountId: string) => void = () => {};

  constructor(private readonly ctx: IdentityContext) {}

  /**
   * `proof` vuelve a mirar, con la cuenta bloqueada, que sigue valiendo aquello con lo que se entra:
   * terminar una recuperación quita contactos y llaves a la vez que cierra las sesiones.
   */
  async open(
    accountId: string,
    device: DeviceInfo,
    proof?: (tx: IdentityTx) => Promise<boolean>,
    confirmedAt: Date | null = null,
  ): Promise<SessionTokens> {
    return this.ctx.db.transaction(async (tx) => {
      await lockAccount(tx, accountId);
      if (proof && !(await proof(tx))) throw new LumenError('CHALLENGE_EXPIRED');
      return this.insert(this.newId(), accountId, device, tx, confirmedAt);
    });
  }

  /**
   * Cierra todas las sesiones y abre otra, a la vez que otro cambio de la cuenta: o todo, o nada.
   * `also` recibe el identificador de la sesión nueva.
   */
  async replaceAll(
    accountId: string,
    device: DeviceInfo,
    also: (tx: IdentityTx, sessionId: string) => Promise<void>,
  ): Promise<SessionTokens> {
    const id = this.newId();
    const tokens = await this.ctx.db.transaction(async (tx) => {
      await also(tx, id);
      await this.revokeAll(accountId, tx);
      return this.insert(id, accountId, device, tx);
    });
    this.onClosed(accountId);
    return tokens;
  }

  private newId() {
    return uuidv7(this.ctx.clock.now().getTime());
  }

  private async insert(
    id: string,
    accountId: string,
    device: DeviceInfo,
    db: Pick<IdentityContext['db'], 'insert'>,
    confirmedAt: Date | null = null,
  ): Promise<SessionTokens> {
    const now = this.ctx.clock.now();
    await db.insert(sessions).values({
      id,
      accountId,
      deviceName: device.name,
      platform: device.platform,
      createdAt: now,
      lastSeenAt: now,
      confirmedAt,
    });
    return this.issueTokens(id, now, db);
  }

  async authenticate(accessToken: string): Promise<Principal | null> {
    const now = this.ctx.clock.now();
    const [row] = await this.ctx.db
      .select({
        sessionId: sessions.id,
        accountId: sessions.accountId,
        status: accounts.status,
        moderation: accounts.moderation,
        usedAt: sessionTokens.usedAt,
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
    if (!row) return null;
    // Solo la primera vez: así se sabe que la respuesta que lo traía llegó a su destino. Queda en la
    // sesión, porque el token de acceso caduca y se borra mucho antes que ella.
    if (!row.usedAt) {
      await this.ctx.db
        .update(sessionTokens)
        .set({ usedAt: now })
        .where(eq(sessionTokens.digest, this.digest(accessToken)));
      await this.ctx.db
        .update(sessions)
        .set({ lastSeenAt: now })
        .where(eq(sessions.id, row.sessionId));
    }
    return {
      sessionId: row.sessionId,
      accountId: row.accountId,
      frozen: row.status === 'frozen',
      closed: row.moderation === 'cerrada',
    };
  }

  /**
   * Cambia el token de refresco por uno nuevo (SEC-10). Se marca como usado en una sola sentencia,
   * así que dos peticiones a la vez con el mismo token no pueden ganar las dos: la segunda es una
   * repetición, que se atiende anulando a la primera (ver `REFRESH_RETRY_SECONDS`).
   */
  async refresh(refreshToken: string): Promise<SessionTokens> {
    const now = this.ctx.clock.now();
    const digest = this.digest(refreshToken);
    // Todo en una transacción con la fila del token bloqueada: la segunda de dos peticiones a la
    // vez espera a que la primera termine y entonces la ve como ya usada.
    const outcome = await this.ctx.db.transaction(async (tx) => {
      const [token] = await tx
        .select()
        .from(sessionTokens)
        .where(and(eq(sessionTokens.digest, digest), eq(sessionTokens.kind, 'refresh')))
        .for('update');
      if (!token) return null;
      const retried = token.usedAt !== null;
      const late = token.usedAt && addSeconds(token.usedAt, REFRESH_RETRY_SECONDS) <= now;
      if (late && (await this.advanced(tx, token.sessionId, token.usedAt!)))
        return { stolen: token.sessionId, tokens: null };
      const [session] = await tx
        .select()
        .from(sessions)
        .where(and(eq(sessions.id, token.sessionId), isNull(sessions.revokedAt)));
      if (!session || token.expiresAt <= now) return null;
      if (retried) {
        await this.voidIssued(tx, session.id);
        // Lo que se use desde ahora es de esta entrega: otra respuesta perdida no es un robo.
        await tx.update(sessionTokens).set({ usedAt: now }).where(eq(sessionTokens.digest, digest));
      } else
        await tx
          .update(sessionTokens)
          .set({
            usedAt: now,
            expiresAt: new Date(
              Math.min(
                token.expiresAt.getTime(),
                addSeconds(now, USED_REFRESH_TTL_SECONDS).getTime(),
              ),
            ),
          })
          .where(eq(sessionTokens.digest, digest));
      await tx.update(sessions).set({ lastSeenAt: now }).where(eq(sessions.id, session.id));
      return { stolen: null, tokens: await this.issueTokens(session.id, now, tx) };
    });
    if (outcome?.stolen) await this.revoke(outcome.stolen);
    if (!outcome?.tokens) throw new LumenError('UNAUTHENTICATED');
    return outcome.tokens;
  }

  /** Si alguien ha usado la sesión (su acceso o su refresco) después de `usedAt`. */
  private async advanced(tx: IdentityTx, sessionId: string, usedAt: Date): Promise<boolean> {
    const [later] = await tx
      .select({ id: sessions.id })
      .from(sessions)
      .where(and(eq(sessions.id, sessionId), gt(sessions.lastSeenAt, usedAt)));
    return later !== undefined;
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

  /**
   * Cierra una sesión del propio usuario. Las de otros no existen para él (404). Con la cuenta
   * congelada solo puede salir de la suya.
   */
  async close(principal: Principal, sessionId: string): Promise<void> {
    if (principal.frozen && sessionId !== principal.sessionId)
      throw new LumenError('ACCOUNT_FROZEN');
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
    this.onClosed(principal.accountId);
  }

  /** «Cerrar todas las demás»: deja abierta solo la sesión actual. `also`, como en `closeAll`. */
  async closeOthers(
    principal: Principal,
    also: (tx: IdentityTx) => Promise<void> = async () => {},
  ): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      await also(tx);
      await tx
        .update(sessions)
        .set({ revokedAt: this.ctx.clock.now() })
        .where(
          and(
            eq(sessions.accountId, principal.accountId),
            ne(sessions.id, principal.sessionId),
            isNull(sessions.revokedAt),
          ),
        );
    });
    this.onClosed(principal.accountId);
  }

  /** Ids de las sesiones abiertas: la mensajería solo entrega a sus dispositivos. */
  async openIds(accountId: string): Promise<string[]> {
    const rows = await this.ctx.db
      .select({ id: sessions.id })
      .from(sessions)
      .where(and(eq(sessions.accountId, accountId), isNull(sessions.revokedAt)));
    return rows.map((r) => r.id);
  }

  /**
   * Cierra todas las sesiones de una cuenta. Con `also`, a la vez que otro cambio de la cuenta: o
   * las dos cosas, o ninguna.
   */
  async closeAll(
    accountId: string,
    also: (tx: IdentityContext['db']) => Promise<void> = async () => {},
  ): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      await also(tx);
      await this.revokeAll(accountId, tx);
    });
    this.onClosed(accountId);
  }

  private async revokeAll(accountId: string, db: Pick<IdentityContext['db'], 'update'>) {
    await db
      .update(sessions)
      .set({ revokedAt: this.ctx.clock.now() })
      .where(and(eq(sessions.accountId, accountId), isNull(sessions.revokedAt)));
  }

  private async revoke(sessionId: string) {
    const [session] = await this.ctx.db
      .update(sessions)
      .set({ revokedAt: this.ctx.clock.now() })
      .where(eq(sessions.id, sessionId))
      .returning({ accountId: sessions.accountId });
    if (session) this.onClosed(session.accountId);
  }

  /**
   * En una repetición, lo que se entregó la primera vez deja de valer: los tokens de acceso se
   * borran y el de refresco queda como usado hace mucho, fuera del margen, de modo que presentarlo
   * no es otra repetición sino una reutilización que cierra la sesión.
   */
  private async voidIssued(
    tx: Pick<IdentityContext['db'], 'delete' | 'update'>,
    sessionId: string,
  ) {
    const ofSession = eq(sessionTokens.sessionId, sessionId);
    await tx.delete(sessionTokens).where(and(ofSession, eq(sessionTokens.kind, 'access')));
    await tx
      .update(sessionTokens)
      .set({ usedAt: VOIDED_AT })
      .where(and(ofSession, eq(sessionTokens.kind, 'refresh'), isNull(sessionTokens.usedAt)));
  }

  private async issueTokens(
    sessionId: string,
    now: Date,
    db: Pick<IdentityContext['db'], 'insert'> = this.ctx.db,
  ): Promise<SessionTokens> {
    const accessToken = randomToken();
    const refreshToken = randomToken();
    const accessExpiresAt = addSeconds(now, ACCESS_TTL_SECONDS);
    const refreshExpiresAt = addSeconds(now, REFRESH_TTL_SECONDS);
    await db.insert(sessionTokens).values([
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
