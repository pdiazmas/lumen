import {
  LumenError,
  RECOVERY_WAIT_SECONDS,
  type AuthResult,
  type DeviceInfo,
  type PendingRecovery,
  type RecoveryStatus,
} from '@lumen/contracts';
import { randomToken } from '@lumen/crypto';
import { and, eq, inArray } from 'drizzle-orm';
import type { AccessService } from './access';
import { accountContacts, assertActive, findAccount } from './accounts';
import { addSeconds, type IdentityContext } from './context';
import type { SessionService } from './sessions';
import { accounts, recoveries } from './schema';
import { digestOf } from './sealing';

const REJECTED: RecoveryStatus = { status: 'rejected', readyAt: null };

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
  async verify(recoveryId: string): Promise<RecoveryStatus> {
    const row = await this.find(recoveryId);
    if (row?.status !== 'verifying') return this.status(recoveryId);
    const result = await this.ctx.verifier.result(row.verificationId);
    if (result.status === 'pending' || result.status === 'needs_review')
      return { status: 'rejected', readyAt: null };
    const approved = result.status === 'approved' && result.isAdult === true;
    const readyAt = addSeconds(this.ctx.clock.now(), RECOVERY_WAIT_SECONDS);
    await this.ctx.db
      .update(recoveries)
      .set(approved ? { status: 'waiting', readyAt } : { status: 'rejected' })
      .where(eq(recoveries.digest, row.digest));
    if (approved) await this.notifyOwner(row.accountId);
    return this.status(recoveryId);
  }

  async status(recoveryId: string): Promise<RecoveryStatus> {
    const row = await this.find(recoveryId);
    if (!row || row.status === 'verifying' || row.status === 'rejected') return REJECTED;
    if (row.status === 'waiting' && row.readyAt! <= this.ctx.clock.now())
      return { status: 'ready', readyAt: row.readyAt!.toISOString() };
    return { status: row.status, readyAt: row.readyAt?.toISOString() ?? null };
  }

  /** Pasada la espera: cierra todas las sesiones anteriores y abre una en el dispositivo nuevo. */
  async finish(recoveryId: string, device: DeviceInfo): Promise<AuthResult> {
    const row = await this.find(recoveryId);
    if (!row || (await this.status(recoveryId)).status !== 'ready')
      throw new LumenError('FORBIDDEN');
    assertActive(await findAccount(this.ctx, row.accountId));
    await this.ctx.db
      .update(recoveries)
      .set({ status: 'completed' })
      .where(eq(recoveries.digest, row.digest));
    await this.sessions.closeAll(row.accountId);
    return this.access.signIn(row.accountId, device);
  }

  /** Para el dueño, desde cualquier sesión abierta: ver y cancelar una recuperación en curso. */
  async pending(accountId: string): Promise<PendingRecovery> {
    const [row] = await this.ctx.db
      .select({ readyAt: recoveries.readyAt })
      .from(recoveries)
      .where(and(eq(recoveries.accountId, accountId), eq(recoveries.status, 'waiting')));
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

  private async notifyOwner(accountId: string) {
    for (const contact of await accountContacts(this.ctx, accountId)) {
      await this.ctx.sender.send(
        { channel: contact.channel === 'phone' ? 'sms' : 'email', address: contact.value },
        'recovery_started',
        { hours: String(RECOVERY_WAIT_SECONDS / 3600) },
      );
    }
  }

  private async find(recoveryId: string) {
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
