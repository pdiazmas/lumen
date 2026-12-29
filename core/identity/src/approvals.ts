import {
  LINK_CODE_LENGTH,
  LumenError,
  type Approval,
  type ApprovalStart,
  type LinkApproveRequest,
  type LinkStart,
} from '@lumen/contracts';
import { randomToken, uuidv7 } from '@lumen/crypto';
import { and, desc, eq, exists, gt, inArray, isNull, ne } from 'drizzle-orm';
import { randomInt } from 'node:crypto';
import { addSeconds, type IdentityContext } from './context';
import type { IdentityTx } from './db';
import { linkCode } from './link-code';
import { approvals, pendingLogins, sessions } from './schema';
import { digestOf } from './sealing';
import { UNPROVEN_AT, type Principal } from './sessions';

const APPROVAL_TTL_SECONDS = 5 * 60;
/** Solo la app: un navegador no sirve de llave de otro. */
const PHONES = ['ios', 'android'];

type ApprovalRow = typeof approvals.$inferSelect;
type NewRequest = Pick<ApprovalRow, 'kind' | 'deviceName'> &
  Partial<Pick<ApprovalRow, 'accountId' | 'codeDigest' | 'pendingId' | 'sessionId' | 'number'>>;

const openPhones = (ctx: IdentityContext, accountId: string) =>
  ctx.db
    .select({ id: sessions.id })
    .from(sessions)
    .where(
      and(
        eq(sessions.accountId, accountId),
        inArray(sessions.platform, PHONES),
        isNull(sessions.revokedAt),
      ),
    );

/** Lo que espera el permiso de este móvil; a un navegador no se le dice nada. */
export async function waitingFor(ctx: IdentityContext, me: Principal): Promise<ApprovalRow[]> {
  const mine = openPhones(ctx, me.accountId).as('mine');
  return ctx.db
    .select()
    .from(approvals)
    .where(
      and(
        eq(approvals.accountId, me.accountId),
        eq(approvals.status, 'waiting'),
        gt(approvals.expiresAt, ctx.clock.now()),
        exists(ctx.db.select().from(mine).where(eq(mine.id, me.sessionId))),
      ),
    )
    .orderBy(desc(approvals.createdAt));
}

const describe = (row: ApprovalRow): Approval => ({
  id: row.id,
  kind: row.kind,
  deviceName: row.deviceName,
  createdAt: row.createdAt.toISOString(),
  expiresAt: row.expiresAt.toISOString(),
});

/**
 * El móvil como autenticador (D-290). Un navegador pide entrar, saltarse la contraseña de dos pasos
 * o confirmar una acción delicada, y la persona lo aprueba desde la app. Siempre es una opción más:
 * sin el móvil siguen valiendo el código, la contraseña y la passkey.
 */
export class ApprovalService {
  /** Una cuenta tiene algo que aprobar: para avisar a sus móviles sin esperar a la ronda. */
  onAsked: (accountId: string) => void = () => {};

  constructor(private readonly ctx: IdentityContext) {}

  /** «Entrar con tu móvil»: aún no se sabe de quién es; lo dirá el móvil que lea el código. */
  async askToEnter(deviceName: string): Promise<LinkStart> {
    const code = linkCode(LINK_CODE_LENGTH);
    const codeDigest = this.codeDigest(code);
    return { ...(await this.ask({ kind: 'login', deviceName, codeDigest })), code };
  }

  /** En lugar de la contraseña de dos pasos. El código del correo ya se ha comprobado. */
  async askSecondFactor(pendingId: string): Promise<ApprovalStart> {
    const [pending] = await this.ctx.db
      .select()
      .from(pendingLogins)
      .where(
        and(eq(pendingLogins.id, pendingId), gt(pendingLogins.expiresAt, this.ctx.clock.now())),
      );
    if (!pending) throw new LumenError('CHALLENGE_EXPIRED');
    if (pending.platform !== 'web') throw new LumenError('CONFLICT');
    const { accountId, deviceName } = pending;
    return this.askPhone({ kind: 'second_factor', accountId, deviceName, pendingId });
  }

  /** En lugar del código que confirma una acción delicada. */
  async askConfirmation({ accountId, sessionId }: Principal): Promise<ApprovalStart> {
    const [session] = await this.ctx.db.select().from(sessions).where(eq(sessions.id, sessionId));
    if (session?.platform !== 'web' || session.confirmedAt?.getTime() === UNPROVEN_AT.getTime())
      throw new LumenError('CONFLICT');
    const { deviceName } = session;
    return this.askPhone({ kind: 'confirm', accountId, deviceName, sessionId });
  }

  private async askPhone(request: NewRequest & { accountId: string }): Promise<ApprovalStart> {
    if (!(await openPhones(this.ctx, request.accountId).limit(1)).length)
      throw new LumenError('CONFLICT');
    const number = randomInt(10, 100);
    const asked = await this.ask({ ...request, number });
    this.onAsked(request.accountId);
    return { ...asked, number };
  }

  /** Pedirlo otra vez anula lo anterior: cada paso intermedio y cada sesión esperan una respuesta. */
  private async ask(request: NewRequest) {
    const now = this.ctx.clock.now();
    const requestId = randomToken();
    const fresh = {
      ...request,
      id: uuidv7(now.getTime()),
      digest: this.digest(requestId),
      status: 'waiting' as const,
      approvedBy: null,
      sealedChats: null,
      createdAt: now,
      expiresAt: addSeconds(now, APPROVAL_TTL_SECONDS),
    };
    const target = request.pendingId ? approvals.pendingId : approvals.sessionId;
    await this.ctx.db.insert(approvals).values(fresh).onConflictDoUpdate({ target, set: fresh });
    return { requestId, expiresAt: fresh.expiresAt.toISOString() };
  }

  /** Lo que ha contestado el móvil a quien lo pidió. */
  async find(requestId: string): Promise<ApprovalRow> {
    const [row] = await this.ctx.db
      .select()
      .from(approvals)
      .where(
        and(
          eq(approvals.digest, this.digest(requestId)),
          gt(approvals.expiresAt, this.ctx.clock.now()),
        ),
      );
    if (!row) throw new LumenError('CHALLENGE_EXPIRED');
    return row;
  }

  /**
   * Gasta un permiso ya dado, junto con el paso intermedio que daba por bueno. No vale si entretanto
   * se ha cerrado la sesión del móvil que lo dio.
   */
  async spend(tx: IdentityTx, { id, approvedBy, pendingId }: ApprovalRow): Promise<boolean> {
    const spent = await tx
      .delete(approvals)
      .where(and(eq(approvals.id, id), eq(approvals.status, 'approved')))
      .returning({ id: approvals.id });
    if (!spent.length || !approvedBy) return false;
    if (pendingId) await tx.delete(pendingLogins).where(eq(pendingLogins.id, pendingId));
    const [open] = await tx
      .select({ id: sessions.id })
      .from(sessions)
      .where(and(eq(sessions.id, approvedBy), isNull(sessions.revokedAt)));
    return !!open;
  }

  async pending(me: Principal): Promise<Approval[]> {
    return (await waitingFor(this.ctx, me)).map(describe);
  }

  /** De quién es el código que se ha leído, antes de dejarle entrar. */
  async findLink(me: Principal, code: string): Promise<Approval> {
    await this.assertPhone(me);
    const [row] = await this.ctx.db.select().from(approvals).where(this.waitingLink(code));
    if (!row) throw new LumenError('CHALLENGE_EXPIRED');
    return describe(row);
  }

  /** Deja entrar en esta cuenta al navegador que enseña ese código. */
  async approveLink(me: Principal, { code, chats }: LinkApproveRequest): Promise<void> {
    await this.assertPhone(me);
    const { accountId, sessionId } = me;
    const approved = await this.ctx.db
      .update(approvals)
      .set({ status: 'approved', accountId, approvedBy: sessionId, sealedChats: chats ?? null })
      .where(this.waitingLink(code))
      .returning({ id: approvals.id });
    if (!approved.length) throw new LumenError('CHALLENGE_EXPIRED');
  }

  /**
   * Contesta a una petición. Con un número que no es el que enseña el navegador queda rechazada: hay
   * un solo intento, así que quien aprueba sin mirar no deja entrar a otro.
   */
  async decide(me: Principal, id: string, number: number | null): Promise<void> {
    await this.assertPhone(me);
    const right = await this.ctx.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(approvals)
        .where(
          and(
            eq(approvals.id, id),
            eq(approvals.accountId, me.accountId),
            ne(approvals.kind, 'login'),
            eq(approvals.status, 'waiting'),
            gt(approvals.expiresAt, this.ctx.clock.now()),
          ),
        )
        .for('update');
      if (!row) throw new LumenError('CHALLENGE_EXPIRED');
      const approved = number === row.number;
      await tx
        .update(approvals)
        .set({ status: approved ? 'approved' : 'denied', approvedBy: me.sessionId })
        .where(eq(approvals.id, id));
      if (approved && row.sessionId)
        await tx
          .update(sessions)
          .set({ confirmedAt: this.ctx.clock.now(), confirmedContact: null })
          .where(eq(sessions.id, row.sessionId));
      return approved;
    });
    if (!right && number !== null) throw new LumenError('INVALID_CREDENTIALS');
  }

  private waitingLink(code: string) {
    return and(
      eq(approvals.codeDigest, this.codeDigest(code)),
      eq(approvals.status, 'waiting'),
      gt(approvals.expiresAt, this.ctx.clock.now()),
    );
  }

  private async assertPhone({ accountId, sessionId }: Principal): Promise<void> {
    const phones = await openPhones(this.ctx, accountId);
    if (!phones.some(({ id }) => id === sessionId)) throw new LumenError('FORBIDDEN');
  }

  private digest(requestId: string) {
    return digestOf(this.ctx.keys, 'approval', requestId);
  }

  private codeDigest(code: string) {
    return digestOf(this.ctx.keys, 'approval-code', code);
  }
}
