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
import { and, asc, count, eq, exists, gt, inArray, isNull, lt, ne, or } from 'drizzle-orm';
import {
  accountContacts,
  describeAccount,
  findAccount,
  openContact,
  tellContacts,
  type OpenContact,
} from './accounts';
import type { ConfirmationService } from './confirmation';
import { contactChanges, recentlyRemoved, undoContactChanges } from './contact-history';
import { addSeconds, type IdentityContext } from './context';
import { lockAccount, type IdentityTx } from './db';
import type { Principal, SessionService } from './sessions';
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
import { formerOwner } from './usernames';
import { dropUndecided } from './verification';

const REJECTED: RecoveryStatus = { status: 'rejected', readyAt: null };

/** Lo que dura abierta una recuperación ya lista: después hay que empezar otra. */
export const RECOVERY_READY_SECONDS = 7 * 24 * 3600;
/** Margen para repetir el final si su respuesta se perdió por el camino (ROB-104). */
export const RECOVERY_RETRY_SECONDS = 300;
/** Comprobaciones dudosas de una misma cuenta que pueden esperar a la vez a una persona. */
export const REVIEWS_PER_ACCOUNT = 3;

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
    private readonly confirmation: ConfirmationService,
  ) {}

  async start(username: string): Promise<{ recoveryId: string; sessionId: string }> {
    this.assertOpen();
    const recoveryId = randomToken(32);
    const name = username.toLowerCase();
    // El @usuario de antes también vale: puede haberlo cambiado quien robó la cuenta.
    const former = await formerOwner(this.ctx, name);
    const [account] = await this.ctx.db
      .select({ id: accounts.id, verification: accounts.verification })
      .from(accounts)
      .where(former ? eq(accounts.id, former) : eq(accounts.username, name));
    // Sin cuenta que recuperar se abre igualmente una verificación, que no se guarda: la respuesta
    // tiene la misma forma y no dice si el nombre de usuario existe.
    if (account?.verification !== 'approved')
      return { recoveryId, sessionId: (await this.ctx.verifier.start(randomToken(16))).sessionId };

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

  /** También corta las que ya estaban en marcha. No depende de la cuenta: no dice si existe. */
  private assertOpen() {
    if (!this.ctx.recoveryOpen) throw new LumenError('RECOVERY_CLOSED');
  }

  /** Comprueba el selfie y el documento. Si se aprueba, empieza la espera y se avisa al dueño. */
  async verify(recoveryId: string, language?: Locale): Promise<RecoveryStatus> {
    this.assertOpen();
    const row = await this.find(recoveryId);
    if (row?.status !== 'verifying') return this.status(recoveryId);
    const review = await this.review(row);
    const result = review ?? (await this.ctx.verifier.result(row.verificationId));
    if (result.status === 'needs_review' && !review) await this.askReview(row, result.isAdult);
    if (result.status === 'approved' && result.isAdult === true) await this.wait(row, language);
    else if (result.status === 'approved' || result.status === 'rejected')
      await this.move(row, 'verifying', { status: 'rejected' });
    return this.status(recoveryId);
  }

  /**
   * Una comprobación dudosa la mira una persona. Empezar no pide sesión, así que solo caben unas
   * pocas por cuenta: si no, cualquiera llenaría la cola del equipo.
   */
  private async askReview(row: RecoveryRow, isAdult: boolean | null) {
    const { accountId } = row;
    const asked = await this.ctx.db.transaction(async (tx) => {
      await lockAccount(tx, accountId);
      const [open] = await tx
        .select({ value: count() })
        .from(recoveries)
        .innerJoin(verifications, eq(verifications.id, recoveries.verificationId))
        .where(
          and(
            eq(recoveries.accountId, accountId),
            eq(recoveries.status, 'verifying'),
            eq(verifications.status, 'needs_review'),
          ),
        );
      if ((open?.value ?? 0) >= REVIEWS_PER_ACCOUNT) return false;
      await tx
        .insert(verifications)
        .values({
          id: row.verificationId,
          accountId,
          status: 'needs_review',
          isAdult,
          createdAt: this.ctx.clock.now(),
        })
        .onConflictDoNothing();
      return true;
    });
    if (!asked) await this.move(row, 'verifying', { status: 'rejected' });
  }

  /** Mientras la mira una persona del equipo, es una espera que aún no tiene fecha. */
  async status(recoveryId: string): Promise<RecoveryStatus> {
    const row = this.ctx.recoveryOpen ? await this.find(recoveryId) : undefined;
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
   * contacto recientes, descongela la cuenta y abre una sesión en el dispositivo nuevo. Si la cerró
   * la moderación, la sesión es la limitada: leer el motivo, reclamar y llevarse sus datos.
   */
  async finish(recoveryId: string, device: DeviceInfo): Promise<AuthResult> {
    this.assertOpen();
    const found = await this.find(recoveryId);
    if (!found) throw new LumenError('FORBIDDEN');
    const { accountId } = found;
    let dropped: OpenContact[] = [];
    const tokens = await this.sessions.replaceAll(accountId, device, async (tx, sessionId) => {
      const account = await lockAccount(tx, accountId);
      const [row] = await tx.select().from(recoveries).where(eq(recoveries.digest, found.digest));
      if (!row || !(await this.canFinish(tx, row))) throw new LumenError('FORBIDDEN');
      const now = this.ctx.clock.now();
      await tx
        .update(recoveries)
        .set({ status: 'completed', completedAt: row.completedAt ?? now, sessionId })
        .where(eq(recoveries.digest, row.digest));
      if (row.status === 'completed') return;
      await this.cancelAll(tx, accountId);
      await tx
        .update(accounts)
        // El cupo de cambios de @usuario lo pudo gastar quien robó la cuenta.
        .set({ status: 'active', frozenAt: null, renames: 0, renamesSince: null })
        .where(eq(accounts.id, accountId));
      await dropUndecided(tx, accountId, 'reactivate');
      const out = await undoContactChanges(tx, account, row.createdAt);
      dropped = out.map((contact) => openContact(this.ctx, contact));
      for (const table of [passkeys, secondFactors, pendingLogins])
        await tx.delete(table).where(eq(table.accountId, accountId));
    });
    // Puede ser el móvil nuevo de su dueño y no el de un ladrón: que sepa que tiene que volver a ponerlo.
    if (dropped.length)
      await tellContacts(this.ctx, dropped, 'contact_removed').catch(() => undefined);
    const account = await describeAccount(this.ctx, accountId);
    return { status: 'authenticated', created: false, account, tokens };
  }

  /** Para el dueño, desde cualquier sesión abierta: ver y cancelar una recuperación en curso. */
  async pending(accountId: string): Promise<PendingRecovery> {
    const row = (await this.open(accountId)).find((open) => open.status === 'waiting');
    const blocked = row ? await this.blockedFrom(accountId) : null;
    return {
      pending: !!row,
      readyAt: row?.readyAt?.toISOString() ?? null,
      canCancel: !blocked || blocked.settled.length > 0,
    };
  }

  async cancel(principal: Principal): Promise<void> {
    await this.assertMayStop(principal);
    if (!(await this.stop(principal.accountId))) throw new LumenError('CONFLICT');
  }

  /**
   * La para. Dice si había alguna: con la cuenta bloqueada, para no decir que sí de una que está
   * terminando en ese momento.
   */
  async stop(accountId: string): Promise<boolean> {
    return this.ctx.db.transaction(async (tx) => {
      await lockAccount(tx, accountId);
      if (!(await this.open(accountId, tx)).length) return false;
      await this.cancelAll(tx, accountId);
      return true;
    });
  }

  /**
   * Quien puede parar una recuperación en marcha, y por tanto también borrar la cuenta mientras
   * dura. Con los contactos cambiados hace poco, la sesión puede ser la del ladrón que los cambió, y
   * quien recupera ha enseñado su documento y su cara: hay que confirmar con un código que llegue a
   * uno de los contactos de antes. Si no queda ninguno, lo resuelve soporte.
   */
  async assertMayStop(principal: Principal): Promise<void> {
    const blocked = await this.blockedFrom(principal.accountId);
    if (!blocked) return;
    const confirmed = await this.confirmation.recentContact(principal);
    if (confirmed && blocked.settled.includes(confirmed)) return;
    throw new LumenError(
      blocked.settled.length && !confirmed ? 'CONFIRMATION_REQUIRED' : 'FORBIDDEN',
    );
  }

  /**
   * Si hay una recuperación en marcha y los contactos han cambiado desde un mes antes de pedirla,
   * los que siguen siendo de antes. Contar desde que se pidió evita que baste con esperar al día 30.
   */
  private async blockedFrom(accountId: string): Promise<{ settled: string[] } | null> {
    const [oldest] = await this.open(accountId);
    if (!oldest) return null;
    const account = await findAccount(this.ctx, accountId);
    const { changed, settled } = await contactChanges(this.ctx, account, oldest.createdAt);
    return changed ? { settled } : null;
  }

  /**
   * Las que han pasado el selfie y no han terminado, o esperan a que lo mire una persona, de la más
   * antigua a la más nueva. Una recién empezada no cuenta: cualquiera puede empezarla.
   */
  private async open(
    accountId: string,
    db: Pick<IdentityContext['db'], 'select'> = this.ctx.db,
  ): Promise<RecoveryRow[]> {
    const { clock } = this.ctx;
    const review = db
      .select({ id: verifications.id })
      .from(verifications)
      .where(eq(verifications.id, recoveries.verificationId));
    return db
      .select()
      .from(recoveries)
      .where(
        and(
          eq(recoveries.accountId, accountId),
          or(
            and(
              eq(recoveries.status, 'waiting'),
              gt(recoveries.readyAt, addSeconds(clock.now(), -RECOVERY_READY_SECONDS)),
            ),
            and(eq(recoveries.status, 'verifying'), exists(review)),
          ),
        ),
      )
      .orderBy(asc(recoveries.createdAt));
  }

  /** Cancela todas las de la cuenta, y con ellas las fotos dudosas que ya nadie tiene que mirar. */
  private async cancelAll(tx: IdentityTx, accountId: string): Promise<void> {
    const cancelled = await tx
      .update(recoveries)
      .set({ status: 'cancelled' })
      .where(
        and(
          eq(recoveries.accountId, accountId),
          inArray(recoveries.status, ['verifying', 'waiting']),
        ),
      )
      .returning({ id: recoveries.verificationId });
    if (!cancelled.length) return;
    await tx
      .update(verifications)
      .set({ status: 'rejected', completedAt: this.ctx.clock.now() })
      .where(
        and(
          eq(verifications.status, 'needs_review'),
          inArray(
            verifications.id,
            cancelled.map(({ id }) => id),
          ),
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
        [...own, ...(await recentlyRemoved(this.ctx, row.accountId, row.createdAt))],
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
