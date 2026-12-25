import {
  LumenError,
  RECOVERY_WAIT_SECONDS,
  type AuthResult,
  type DeviceInfo,
  type Locale,
  type PendingRecovery,
  type RecoveryStatus,
} from '@lumen/contracts';
import { randomToken } from '@lumen/crypto';
import { and, eq, gt, inArray, isNull, lt, ne, or } from 'drizzle-orm';
import { accountContacts, describeAccount, findAccount, tellContacts } from './accounts';
import { contactsChanged, recentlyRemoved, undoContactChanges } from './contact-history';
import { addSeconds, type IdentityContext } from './context';
import { lockAccount, type IdentityTx } from './db';
import type { SessionService } from './sessions';
import {
  accounts,
  passkeys,
  pendingLogins,
  recoveries,
  secondFactors,
  sessions,
  verifications,
} from './schema';
import { digestOf } from './sealing';

const REJECTED: RecoveryStatus = { status: 'rejected', readyAt: null };

/** Lo que dura abierta una recuperación ya lista: después hay que empezar otra. */
export const RECOVERY_READY_SECONDS = 7 * 24 * 3600;
/** Margen para repetir el final si su respuesta se perdió por el camino (ROB-104). */
export const RECOVERY_RETRY_SECONDS = 300;

type RecoveryRow = typeof recoveries.$inferSelect;

/**
 * Recuperación de la cuenta con verificación de identidad (NUC-14). Solo para cuentas verificadas;
 * tras aprobarse espera 24 horas y avisa a todos los contactos para que el dueño pueda cancelarla.
 * Las respuestas no revelan si el nombre de usuario existe.
 */
export class RecoveryService {
  constructor(
    private readonly ctx: IdentityContext,
    private readonly sessions: SessionService,
  ) {}

  async start(username: string): Promise<{ recoveryId: string; sessionId: string }> {
    const recoveryId = randomToken(32);
    const [account] = await this.ctx.db
      .select({ id: accounts.id, verification: accounts.verification })
      .from(accounts)
      .where(eq(accounts.username, username.toLowerCase()));
    // Sin cuenta que recuperar se abre igualmente una verificación, que no se guarda: la respuesta
    // tiene la misma forma y no dice si el nombre de usuario existe.
    if (account?.verification !== 'approved')
      return { recoveryId, ...(await this.ctx.verifier.start(randomToken(16))) };

    const { sessionId } = await this.ctx.verifier.start(account.id);
    await this.ctx.db.insert(recoveries).values({
      digest: this.digest(recoveryId),
      accountId: account.id,
      verificationId: sessionId,
      status: 'verifying',
      createdAt: this.ctx.clock.now(),
    });
    return { recoveryId, sessionId };
  }

  /** Comprueba el selfie y el documento. Si se aprueba, empieza la espera y se avisa al dueño. */
  async verify(recoveryId: string, language?: Locale): Promise<RecoveryStatus> {
    const row = await this.find(recoveryId);
    if (row?.status !== 'verifying') return this.status(recoveryId);
    const review = await this.review(row);
    const result = review ?? (await this.ctx.verifier.result(row.verificationId));
    if (result.status === 'needs_review' && !review)
      await this.ctx.db
        .insert(verifications)
        .values({
          id: row.verificationId,
          accountId: row.accountId,
          status: 'needs_review',
          isAdult: result.isAdult,
          createdAt: this.ctx.clock.now(),
        })
        .onConflictDoNothing();
    if (result.status === 'approved' && result.isAdult === true) await this.wait(row, language);
    else if (result.status === 'approved' || result.status === 'rejected')
      await this.move(row, 'verifying', { status: 'rejected' });
    return this.status(recoveryId);
  }

  /** Mientras la mira una persona del equipo, es una espera que aún no tiene fecha. */
  async status(recoveryId: string): Promise<RecoveryStatus> {
    const row = await this.find(recoveryId);
    if (!row || row.status === 'rejected') return REJECTED;
    if (row.status === 'verifying') {
      const review = await this.review(row);
      if (review?.status === 'needs_review') return { status: 'waiting', readyAt: null };
      if (review?.status !== 'approved') return REJECTED;
      // Aprobada por el personal, pero el aviso al dueño no salió: se reintenta.
      await this.wait(row);
      return this.status(recoveryId);
    }
    const readyAt = row.readyAt?.toISOString() ?? null;
    if (row.status !== 'waiting') return { status: row.status, readyAt };
    if (this.lapsed(row)) return { status: 'cancelled', readyAt };
    return { status: row.readyAt! <= this.ctx.clock.now() ? 'ready' : 'waiting', readyAt };
  }

  /** El personal ya ha decidido una comprobación dudosa: la recuperación sigue, o se acaba. */
  async reviewed(verificationId: string): Promise<void> {
    const [row] = await this.ctx.db
      .select()
      .from(recoveries)
      .where(
        and(eq(recoveries.verificationId, verificationId), eq(recoveries.status, 'verifying')),
      );
    if (!row) return;
    const review = await this.review(row);
    if (review?.status === 'approved') await this.wait(row);
    else await this.move(row, 'verifying', { status: 'rejected' });
  }

  /**
   * Pasada la espera: cierra las sesiones anteriores, quita las llaves de antes (passkeys y
   * contraseña de dos pasos, que pueden ser de quien obligó a recuperarla), deshace los cambios de
   * contacto recientes, descongela la cuenta y abre una sesión en el dispositivo nuevo.
   */
  async finish(recoveryId: string, device: DeviceInfo): Promise<AuthResult> {
    const found = await this.find(recoveryId);
    if (!found) throw new LumenError('FORBIDDEN');
    const { accountId } = found;
    const tokens = await this.sessions.replaceAll(accountId, device, async (tx, sessionId) => {
      const account = await lockAccount(tx, accountId);
      const [row] = await tx.select().from(recoveries).where(eq(recoveries.digest, found.digest));
      if (!row || account.moderation === 'cerrada' || !(await this.canFinish(tx, row)))
        throw new LumenError('FORBIDDEN');
      const now = this.ctx.clock.now();
      await tx
        .update(recoveries)
        .set({ status: 'completed', completedAt: row.completedAt ?? now, sessionId })
        .where(eq(recoveries.digest, row.digest));
      if (row.status === 'completed') return;
      await tx
        .update(recoveries)
        .set({ status: 'cancelled' })
        .where(and(eq(recoveries.accountId, accountId), eq(recoveries.status, 'waiting')));
      await tx
        .update(accounts)
        .set({ status: 'active', frozenAt: null })
        .where(eq(accounts.id, accountId));
      await undoContactChanges(tx, account, row.createdAt);
      for (const table of [passkeys, secondFactors, pendingLogins])
        await tx.delete(table).where(eq(table.accountId, accountId));
    });
    const account = await describeAccount(this.ctx, accountId);
    return { status: 'authenticated', created: false, account, tokens };
  }

  /** Para el dueño, desde cualquier sesión abierta: ver y cancelar una recuperación en curso. */
  async pending(accountId: string): Promise<PendingRecovery> {
    const oldest = addSeconds(this.ctx.clock.now(), -RECOVERY_READY_SECONDS);
    const [row] = await this.ctx.db
      .select({ readyAt: recoveries.readyAt })
      .from(recoveries)
      .where(
        and(
          eq(recoveries.accountId, accountId),
          eq(recoveries.status, 'waiting'),
          gt(recoveries.readyAt, oldest),
        ),
      );
    return {
      pending: !!row,
      readyAt: row?.readyAt?.toISOString() ?? null,
      canCancel: !row || (await this.canCancel(accountId)),
    };
  }

  /**
   * Con los contactos cambiados hace poco no se cancela desde una sesión: puede ser la del ladrón
   * que los cambió, y quien recupera ha enseñado su documento y su cara. Lo resuelve soporte.
   */
  private async canCancel(accountId: string): Promise<boolean> {
    return !(await contactsChanged(this.ctx, await findAccount(this.ctx, accountId)));
  }

  async cancel(accountId: string): Promise<void> {
    if (!(await this.canCancel(accountId))) throw new LumenError('FORBIDDEN');
    await this.ctx.db
      .update(recoveries)
      .set({ status: 'cancelled' })
      .where(
        and(
          eq(recoveries.accountId, accountId),
          inArray(recoveries.status, ['verifying', 'waiting']),
        ),
      );
  }

  /**
   * Empieza la espera y avisa al dueño. Si el aviso no sale por ningún contacto, la espera no
   * empieza: sería a sus espaldas. Quien recupera puede repetirlo.
   */
  private async wait(row: RecoveryRow, language?: Locale) {
    const readyAt = addSeconds(this.ctx.clock.now(), RECOVERY_WAIT_SECONDS);
    if (!(await this.move(row, 'verifying', { status: 'waiting', readyAt }))) return;
    try {
      // También a los contactos quitados hace poco: si los quitó un ladrón, el dueño está ahí.
      const own = await accountContacts(this.ctx, row.accountId);
      await tellContacts(
        this.ctx,
        [...own, ...(await recentlyRemoved(this.ctx, row.accountId))],
        'recovery_started',
        { hours: String(RECOVERY_WAIT_SECONDS / 3600) },
        language,
      );
    } catch (error) {
      await this.move(row, 'waiting', { status: 'verifying', readyAt: null });
      throw error;
    }
    // Solo hay una en marcha por cuenta: la última que ha pasado el selfie. Dos a la vez no se
    // anulan entre sí: cada una quita solo las anteriores.
    await this.ctx.db
      .update(recoveries)
      .set({ status: 'cancelled' })
      .where(
        and(
          eq(recoveries.accountId, row.accountId),
          eq(recoveries.status, 'waiting'),
          ne(recoveries.digest, row.digest),
          or(
            lt(recoveries.readyAt, readyAt),
            and(eq(recoveries.readyAt, readyAt), lt(recoveries.digest, row.digest)),
          ),
        ),
      );
  }

  /** Cambia de estado solo si sigue en el que se vio: una cancelada no revive. */
  private async move(
    row: RecoveryRow,
    from: RecoveryRow['status'],
    to: Partial<RecoveryRow>,
  ): Promise<boolean> {
    const moved = await this.ctx.db
      .update(recoveries)
      .set(to)
      .where(and(eq(recoveries.digest, row.digest), eq(recoveries.status, from)))
      .returning({ digest: recoveries.digest });
    return moved.length > 0;
  }

  /** Lo que dijo o tiene que decir el personal de una comprobación dudosa. */
  private async review(row: RecoveryRow) {
    const [found] = await this.ctx.db
      .select({ status: verifications.status, isAdult: verifications.isAdult })
      .from(verifications)
      .where(eq(verifications.id, row.verificationId));
    return found;
  }

  /**
   * Lista y sin caducar, o terminada hace un momento y repetida porque se perdió la respuesta. Se
   * repite solo si la sesión que abrió sigue abierta: si el dueño la ha cerrado, se acabó.
   */
  private async canFinish(tx: IdentityTx, row: RecoveryRow): Promise<boolean> {
    const now = this.ctx.clock.now();
    if (row.status === 'completed') {
      if (!row.completedAt || !row.sessionId) return false;
      if (now >= addSeconds(row.completedAt, RECOVERY_RETRY_SECONDS)) return false;
      const [open] = await tx
        .select({ id: sessions.id })
        .from(sessions)
        .where(and(eq(sessions.id, row.sessionId), isNull(sessions.revokedAt)));
      return !!open;
    }
    return row.status === 'waiting' && row.readyAt! <= now && !this.lapsed(row);
  }

  private lapsed(row: RecoveryRow): boolean {
    return addSeconds(row.readyAt!, RECOVERY_READY_SECONDS) <= this.ctx.clock.now();
  }

  private async find(recoveryId: string): Promise<RecoveryRow | undefined> {
    const [row] = await this.ctx.db
      .select()
      .from(recoveries)
      .where(eq(recoveries.digest, this.digest(recoveryId)));
    return row;
  }

  private digest(recoveryId: string) {
    return digestOf(this.ctx.keys, 'recovery', recoveryId);
  }
}
