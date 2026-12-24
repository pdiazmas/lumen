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
import { and, eq, gt, inArray, ne } from 'drizzle-orm';
import type { AccessService } from './access';
import { accountContacts } from './accounts';
import { addSeconds, type IdentityContext } from './context';
import { lockAccount } from './db';
import type { SessionService } from './sessions';
import { accounts, passkeys, pendingLogins, recoveries, secondFactors } from './schema';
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
    private readonly access: AccessService,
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
    const result = await this.ctx.verifier.result(row.verificationId);
    if (result.status === 'pending' || result.status === 'needs_review') return REJECTED;
    if (result.status === 'approved' && result.isAdult === true) await this.wait(row, language);
    else await this.move(row, 'verifying', { status: 'rejected' });
    return this.status(recoveryId);
  }

  async status(recoveryId: string): Promise<RecoveryStatus> {
    const row = await this.find(recoveryId);
    if (!row || row.status === 'verifying' || row.status === 'rejected') return REJECTED;
    const readyAt = row.readyAt?.toISOString() ?? null;
    if (row.status !== 'waiting') return { status: row.status, readyAt };
    if (this.lapsed(row)) return { status: 'cancelled', readyAt };
    return { status: row.readyAt! <= this.ctx.clock.now() ? 'ready' : 'waiting', readyAt };
  }

  /**
   * Pasada la espera: cierra las sesiones anteriores, quita las llaves de antes (passkeys y
   * contraseña de dos pasos, que pueden ser de quien obligó a recuperarla), descongela la cuenta y
   * abre una sesión en el dispositivo nuevo.
   */
  async finish(recoveryId: string, device: DeviceInfo): Promise<AuthResult> {
    const found = await this.find(recoveryId);
    if (!found) throw new LumenError('FORBIDDEN');
    const { accountId } = found;
    await this.ctx.db.transaction(async (tx) => {
      const account = await lockAccount(tx, accountId);
      const [row] = await tx.select().from(recoveries).where(eq(recoveries.digest, found.digest));
      if (!row || account.moderation === 'cerrada' || !this.canFinish(row))
        throw new LumenError('FORBIDDEN');
      if (row.status === 'completed') return;
      const now = this.ctx.clock.now();
      await tx
        .update(recoveries)
        .set({ status: 'completed', completedAt: now })
        .where(eq(recoveries.digest, row.digest));
      await tx
        .update(recoveries)
        .set({ status: 'cancelled' })
        .where(and(eq(recoveries.accountId, accountId), eq(recoveries.status, 'waiting')));
      await tx
        .update(accounts)
        .set({ status: 'active', frozenAt: null })
        .where(eq(accounts.id, accountId));
      for (const table of [passkeys, secondFactors, pendingLogins])
        await tx.delete(table).where(eq(table.accountId, accountId));
    });
    await this.sessions.closeAll(accountId);
    return this.access.signIn(accountId, device);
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
    return { pending: !!row, readyAt: row?.readyAt?.toISOString() ?? null };
  }

  async cancel(accountId: string): Promise<void> {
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
      await this.notifyOwner(row.accountId, language);
    } catch (error) {
      await this.move(row, 'waiting', { status: 'verifying', readyAt: null });
      throw error;
    }
    // Solo hay una en marcha por cuenta: la última que ha pasado el selfie.
    await this.ctx.db
      .update(recoveries)
      .set({ status: 'cancelled' })
      .where(
        and(
          eq(recoveries.accountId, row.accountId),
          eq(recoveries.status, 'waiting'),
          ne(recoveries.digest, row.digest),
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

  /** Lista y sin caducar, o terminada hace un momento y repetida porque se perdió la respuesta. */
  private canFinish(row: RecoveryRow): boolean {
    const now = this.ctx.clock.now();
    if (row.status === 'completed')
      return !!row.completedAt && now < addSeconds(row.completedAt, RECOVERY_RETRY_SECONDS);
    return row.status === 'waiting' && row.readyAt! <= now && !this.lapsed(row);
  }

  private lapsed(row: RecoveryRow): boolean {
    return addSeconds(row.readyAt!, RECOVERY_READY_SECONDS) <= this.ctx.clock.now();
  }

  /** Avisa por todos los contactos. Que falle uno no impide los demás; que fallen todos, sí cuenta. */
  private async notifyOwner(accountId: string, language?: Locale) {
    const contacts = await accountContacts(this.ctx, accountId);
    const sent = await Promise.allSettled(
      contacts.map((contact) =>
        this.ctx.sender.send(
          {
            channel: contact.channel === 'phone' ? 'sms' : 'email',
            address: contact.value,
            language,
          },
          'recovery_started',
          { hours: String(RECOVERY_WAIT_SECONDS / 3600) },
        ),
      ),
    );
    if (!sent.some((result) => result.status === 'fulfilled'))
      throw new LumenError('DELIVERY_FAILED');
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
