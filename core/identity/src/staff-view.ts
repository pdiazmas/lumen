import {
  ACCOUNTS_PAGE,
  LumenError,
  type AccountContact,
  type AccountFilter,
  type KycDecision,
  type KycReview,
  type StaffAccount,
  type VerificationState,
} from '@lumen/contracts';
import {
  and,
  count,
  desc,
  eq,
  inArray,
  like,
  max,
  min,
  ne,
  not,
  notInArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { accountContacts, findAccount, tellOwner, type AccountRow } from './accounts';
import type { IdentityContext } from './context';
import { limited } from './directory';
import type { PlusService } from './plus';
import type { RecoveryService } from './recovery';
import { accounts, recoveries, verifications } from './schema';
import type { SessionService } from './sessions';
import { dropUndecided } from './verification';

/** Cuenta para el panel interno, sin el recuento de denuncias (lo pone la moderación). */
export type StaffAccountView = Omit<StaffAccount, 'reports' | 'measured'>;

const FILTERS: Record<AccountFilter, SQL | undefined> = {
  todos: undefined,
  verificados: eq(accounts.verification, 'approved'),
  restringidos: limited,
};
/** Cuentas que aún no tienen un resultado que una revisión antigua no pueda cambiar. */
const UNDECIDED = notInArray(accounts.verification, ['approved', 'underage']);
const FROZEN = eq(accounts.status, 'frozen');
/** El selfie para reactivar una cuenta congelada, que ya puede estar verificada (NUC-25). */
const TO_REACTIVATE = eq(verifications.purpose, 'reactivate');
/** O la comprobación es de una recuperación: esas son siempre de cuentas ya verificadas (NUC-14). */
const FOR_RECOVERY = sql<boolean>`exists (select 1 from ${recoveries} where ${recoveries.verificationId} = ${verifications.id} and ${recoveries.status} = 'verifying')`;
const IN_REVIEW = and(
  eq(verifications.status, 'needs_review'),
  or(and(not(TO_REACTIVATE), UNDECIDED), and(TO_REACTIVATE, FROZEN), FOR_RECOVERY),
);
/** Cómo queda la cuenta con cada decisión de una persona sobre su verificación. */
const DECIDED = {
  aprobar: 'approved',
  'nuevas-fotos': 'none',
  rechazar: 'rejected',
} as const satisfies Record<KycDecision['outcome'], VerificationState>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function toView(row: AccountRow): StaffAccountView {
  const status =
    row.moderation === 'cerrada'
      ? 'cerrada'
      : row.moderation === 'restringida' || row.verification === 'underage'
        ? 'restringida'
        : row.status === 'frozen'
          ? 'congelada'
          : 'activa';
  return {
    id: row.id,
    username: row.username,
    status,
    verification: row.verification,
    createdAt: row.createdAt.toISOString(),
  };
}

/**
 * Lo que la identidad enseña y deja hacer al personal (TRV-11, TRV-22): sin credenciales nunca
 * (SEC-36); el contacto solo si el servidor ya comprobó un acceso aprobado.
 */
export class StaffViewService {
  constructor(
    private readonly ctx: IdentityContext,
    private readonly sessions: SessionService,
    private readonly recovery: RecoveryService,
    private readonly plus: PlusService,
  ) {}

  async search(query: string, filter: AccountFilter): Promise<StaffAccountView[]> {
    const q = query.replace(/^@/, '').toLowerCase();
    const match = !q
      ? undefined
      : UUID.test(q)
        ? eq(accounts.id, q)
        : like(accounts.username, `${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    const rows = await this.ctx.db
      .select()
      .from(accounts)
      .where(and(match, FILTERS[filter]))
      // El nombre exacto primero: puede haber más de una página que empiece igual.
      .orderBy(sql`${accounts.username} is distinct from ${q}`, desc(accounts.createdAt))
      .limit(ACCOUNTS_PAGE);
    return rows.map(toView);
  }

  /** Nombre de usuario de cada cuenta, para las colas del panel. */
  async usernames(accountIds: string[]): Promise<Map<string, string | null>> {
    if (accountIds.length === 0) return new Map();
    const rows = await this.ctx.db
      .select({ id: accounts.id, username: accounts.username })
      .from(accounts)
      .where(inArray(accounts.id, accountIds));
    return new Map(rows.map((r) => [r.id, r.username]));
  }

  async account(accountId: string): Promise<StaffAccountView> {
    return toView(await findAccount(this.ctx, accountId));
  }

  /** La cuenta de la que trata un caso, que puede haberse borrado. */
  async accountIfAny(accountId: string): Promise<StaffAccountView | null> {
    const [row] = await this.ctx.db.select().from(accounts).where(eq(accounts.id, accountId));
    return row ? toView(row) : null;
  }

  /** También restringidas y cerradas: un aviso sobre ellas tiene que dar con la cuenta (MED-08). */
  async idByUsername(username: string): Promise<string | null> {
    const [row] = await this.ctx.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.username, username));
    return row?.id ?? null;
  }

  /** Cuentas sin cerrar en las que la verificación dice que es menor de edad, y desde cuándo. */
  async underage(): Promise<{ accountId: string; since: Date }[]> {
    const rows = await this.ctx.db
      .select({
        accountId: accounts.id,
        createdAt: accounts.createdAt,
        since: max(verifications.completedAt),
      })
      .from(accounts)
      .leftJoin(
        verifications,
        and(eq(verifications.accountId, accounts.id), eq(verifications.isAdult, false)),
      )
      .where(and(eq(accounts.verification, 'underage'), ne(accounts.moderation, 'cerrada')))
      .groupBy(accounts.id);
    return rows.map(({ accountId, createdAt, since }) => ({
      accountId,
      since: since ?? createdAt,
    }));
  }

  /**
   * El proveedor se equivocó al decir que era menor: la cuenta vuelve a estar sin verificar y puede
   * repetir la comprobación. No la aprueba nadie a mano. Con la cuenta cerrada no se le dice nada:
   * no podría repetirla.
   */
  async clearUnderage(accountId: string): Promise<void> {
    const [cleared] = await this.ctx.db
      .update(accounts)
      .set({ verification: 'none' })
      .where(and(eq(accounts.id, accountId), eq(accounts.verification, 'underage')))
      .returning({ moderation: accounts.moderation });
    if (!cleared) throw new LumenError('CONFLICT');
    if (cleared.moderation === 'cerrada') return;
    await tellOwner(this.ctx, accountId, 'verification_again').catch(() => {});
  }

  /** Congelada o cerrada: su app no enseña avisos ni llamadas anunciadas. */
  async isCutOff(accountId: string): Promise<boolean> {
    const { status, moderation } = await findAccount(this.ctx, accountId);
    return status === 'frozen' || moderation === 'cerrada';
  }

  /** Dice por correo o SMS lo que una persona sin centro de avisos no puede ver en él. */
  async tell(
    accountId: string,
    news: 'appeal_answered' | 'support_answered' | 'account_reopened',
  ): Promise<void> {
    await tellOwner(this.ctx, accountId, news).catch(() => {});
  }

  async contact(accountId: string): Promise<AccountContact> {
    const list = await accountContacts(this.ctx, accountId);
    const of = (channel: 'phone' | 'email') =>
      list.find((c) => c.channel === channel)?.value ?? null;
    return { phone: of('phone'), email: of('email') };
  }

  /** Un documento bueno de alguien menor sale como «menor», no como aprobado (ESP9-01). */
  async verificationHistory(accountId: string) {
    const rows = await this.ctx.db
      .select({
        status: verifications.status,
        isAdult: verifications.isAdult,
        at: verifications.createdAt,
      })
      .from(verifications)
      .where(eq(verifications.accountId, accountId))
      .orderBy(desc(verifications.createdAt));
    return rows.map(({ status, isAdult, at }) => ({
      status: status === 'approved' && isAdult === false ? ('underage' as const) : status,
      at,
    }));
  }

  // Medidas de moderación (AccountModeration de @lumen/moderation).

  async restrict(accountId: string): Promise<void> {
    await this.setFunds(accountId, null);
    await this.setModeration(accountId, 'restringida');
  }

  /**
   * Cierra la cuenta y todas sus sesiones al momento, o ninguna de las dos cosas, y se lo dice: al
   * entrar verá el motivo. La moderación lo repite cada vez que recalcula: solo se avisa al cerrar.
   * Por estafa, su dinero espera a soporte; lo que soporte ya liberó sigue liberado.
   */
  async close(accountId: string, fraud = false): Promise<void> {
    const { moderation, funds } = await findAccount(this.ctx, accountId);
    await this.setFunds(accountId, fraud ? (funds ?? 'retenido') : null);
    if (moderation === 'cerrada') return;
    await this.sessions.closeAll(accountId, (tx) => this.setModeration(accountId, 'cerrada', tx));
    // Sin poder entrar no puede cancelar lo que paga.
    await this.plus.cancel(accountId);
    await tellOwner(this.ctx, accountId, 'account_closed').catch(() => {});
  }

  /**
   * Para la recuperación en marcha de una cuenta: el dueño lo pide a soporte cuando no puede
   * pararla él, porque ha cambiado de correo y de teléfono hace poco.
   */
  async stopRecovery(accountId: string): Promise<void> {
    if (!(await this.recovery.stop(accountId))) throw new LumenError('NOT_FOUND');
    await tellOwner(this.ctx, accountId, 'recovery_stopped').catch(() => {});
  }

  /**
   * Echa de la cuenta a quien esté dentro sin castigar a su dueño, y se lo dice por cada contacto:
   * es lo que pide una cuenta robada (MED-11).
   */
  async closeSessions(accountId: string): Promise<void> {
    await this.sessions.closeAll(accountId);
    // Cerradas ya están: que un mensaje no salga no lo deshace, y queda en el registro de envíos.
    await tellOwner(this.ctx, accountId, 'sessions_closed').catch(() => {});
  }

  /** Si el dinero de la cuenta espera a que soporte apruebe que lo saque. */
  async fundsHeld(accountId: string): Promise<boolean> {
    return (await findAccount(this.ctx, accountId)).funds === 'retenido';
  }

  /** Soporte aprueba que saque su dinero quien tiene la cuenta cerrada por estafa. */
  async releaseFunds(accountId: string): Promise<void> {
    if (!(await this.fundsHeld(accountId))) throw new LumenError('CONFLICT');
    await this.setFunds(accountId, 'liberado');
  }

  private async setFunds(accountId: string, funds: AccountRow['funds']): Promise<void> {
    await this.ctx.db.update(accounts).set({ funds }).where(eq(accounts.id, accountId));
  }

  async reinstate(accountId: string): Promise<void> {
    await this.setFunds(accountId, null);
    await this.setModeration(accountId, 'none');
  }

  // Verificación de identidad en revisión manual (d-adm-kyc).

  async kycQueue(): Promise<KycReview[]> {
    const rows = await this.inReview().orderBy(verifications.createdAt).limit(50);
    return Promise.all(rows.map((row) => this.toReview(row)));
  }

  /** Cuántas esperan y desde cuándo la más antigua, sin preguntar al proveedor por cada una. */
  async kycStats(): Promise<{ pending: number; oldest: Date | null }> {
    const [row] = await this.ctx.db
      .select({ pending: count(), oldest: min(verifications.createdAt) })
      .from(verifications)
      .innerJoin(accounts, eq(accounts.id, verifications.accountId))
      .where(IN_REVIEW);
    return { pending: row?.pending ?? 0, oldest: row?.oldest ?? null };
  }

  /** Verificaciones en revisión de una cuenta: justifican un acceso temporal (SEC-21). */
  async kycOpen(accountId: string): Promise<string[]> {
    const rows = await this.ctx.db
      .select({ id: verifications.id })
      .from(verifications)
      .innerJoin(accounts, eq(accounts.id, verifications.accountId))
      .where(and(IN_REVIEW, eq(verifications.accountId, accountId)));
    return rows.map((r) => r.id);
  }

  /** Una verificación en revisión, para anotar la decisión antes de tomarla. */
  async kycReview(sessionId: string): Promise<KycReview> {
    const [row] = await this.inReview(eq(verifications.id, sessionId));
    if (!row) throw new LumenError('NOT_FOUND');
    return this.toReview(row);
  }

  /**
   * Decide una verificación en revisión. `nuevas-fotos` deja la cuenta sin verificar para que
   * vuelva a empezar. Rechazar la de un documento de alguien menor vale lo mismo que si lo hubiera
   * dicho el proveedor (ESP9-04). Un resultado de menor de edad es definitivo, y a quien ya
   * consiguió la insignia con otra verificación no se la quita una antigua. Si era de una
   * recuperación, sigue su espera o se acaba, y la cuenta no cambia.
   */
  async decideKyc(sessionId: string, { outcome }: KycDecision): Promise<void> {
    const approved = outcome === 'aprobar';
    const minor = outcome !== 'nuevas-fotos' && !(await this.ctx.verifier.checks(sessionId)).adult;
    if (approved && minor) throw new LumenError('CONFLICT');
    const now = this.ctx.clock.now();
    const [recovery] = await this.ctx.db
      .select({ digest: recoveries.digest })
      .from(recoveries)
      .where(eq(recoveries.verificationId, sessionId));
    const forRecovery = recovery !== undefined;
    const underage = await this.ctx.db.transaction(async (tx) => {
      const [session] = await tx
        .update(verifications)
        .set({
          status: approved ? 'approved' : 'rejected',
          completedAt: now,
          reviewedAt: now,
          ...(approved ? { isAdult: true } : {}),
        })
        .where(and(eq(verifications.id, sessionId), eq(verifications.status, 'needs_review')))
        .returning({ accountId: verifications.accountId, purpose: verifications.purpose });
      if (!session) throw new LumenError('NOT_FOUND');
      // El selfie de reactivar no dice nada de la identidad: ni da la insignia ni la quita.
      if (session.purpose === 'reactivate') return null;
      const underage = minor && !forRecovery;
      if (underage)
        // Como lo guarda la comprobación automática: el documento vale y dice que es menor.
        await tx
          .update(verifications)
          .set({ status: 'approved', isAdult: false })
          .where(eq(verifications.id, sessionId));
      const changed = await tx
        .update(accounts)
        .set({
          verification: underage ? 'underage' : DECIDED[outcome],
          verifiedAt: approved ? now : null,
        })
        .where(and(eq(accounts.id, session.accountId), UNDECIDED))
        .returning({ id: accounts.id });
      if (approved && !changed.length && !forRecovery) throw new LumenError('CONFLICT');
      if (approved && changed.length) await dropUndecided(tx, session.accountId, 'identity');
      return underage ? session.accountId : null;
    });
    if (underage) await this.plus.cancel(underage);
    // Decidida está: si el aviso al dueño no sale, quien recupera lo reintenta al consultarla.
    if (forRecovery) await this.recovery.reviewed(sessionId).catch(() => undefined);
  }

  private async toReview({
    session,
    username,
    recovery,
  }: {
    session: typeof verifications.$inferSelect;
    username: string | null;
    recovery: boolean;
  }): Promise<KycReview> {
    return {
      sessionId: session.id,
      accountId: session.accountId,
      username,
      checks: await this.ctx.verifier.checks(session.id),
      createdAt: session.createdAt.toISOString(),
      recovery,
    };
  }

  private inReview(where?: SQL) {
    return this.ctx.db
      .select({ session: verifications, username: accounts.username, recovery: FOR_RECOVERY })
      .from(verifications)
      .innerJoin(accounts, eq(accounts.id, verifications.accountId))
      .where(and(IN_REVIEW, where))
      .$dynamic();
  }

  private async setModeration(
    accountId: string,
    moderation: AccountRow['moderation'],
    db: Pick<IdentityContext['db'], 'update'> = this.ctx.db,
  ) {
    const updated = await db
      .update(accounts)
      .set({ moderation, moderatedAt: moderation === 'none' ? null : this.ctx.clock.now() })
      .where(eq(accounts.id, accountId))
      .returning({ id: accounts.id });
    // Si la cuenta se ha borrado entretanto, no queda medida que levantar.
    if (updated.length === 0 && moderation !== 'none') throw new LumenError('NOT_FOUND');
  }
}
