import {
  CURRENT_TERMS_VERSION,
  LumenError,
  type ApprovalClaim,
  type AuthResult,
  type DeviceInfo,
  type OtpVerifyRequest,
} from '@lumen/contracts';
import { randomToken, uuidv7 } from '@lumen/crypto';
import { and, eq, lt, sql } from 'drizzle-orm';
import type { ApprovalService } from './approvals';
import { describeAccount, findAccount } from './accounts';
import { addSeconds, type IdentityContext } from './context';
import { isUniqueViolation, type IdentityTx } from './db';
import { OtpService, type VerifiedChallenge } from './otp';
import { PasskeyService } from './passkeys';
import { accounts, closedContacts, consents, contacts, passkeys, pendingLogins } from './schema';
import { seal } from './sealing';
import { SecondFactorService } from './second-factor';
import { SessionService, UNPROVEN_AT } from './sessions';

const PENDING_TTL_SECONDS = 300;
const PENDING_MAX_ATTEMPTS = 5;

/** Alta y entrada: código de un solo uso (NUC-01), dos pasos (NUC-04) y passkeys (NUC-03). */
export class AccessService {
  constructor(
    private readonly ctx: IdentityContext,
    private readonly otp: OtpService,
    private readonly sessions: SessionService,
    private readonly secondFactor: SecondFactorService,
    private readonly passkeys: PasskeyService,
    private readonly approvals: ApprovalService,
  ) {}

  async verifyCode(req: OtpVerifyRequest): Promise<AuthResult> {
    const verified = await this.otp.verify(req.challengeId, req.code, 'login');
    const accountId = await this.accountFor(verified.contactDigest);
    if (accountId) return this.enter(accountId, req.device, verified.contactDigest);
    // Quien entra con un contacto sin cuenta ya ha demostrado que es suyo: se le dice que la
    // cree. Un reto de inicio de sesión no lleva los Términos aceptados, así que no sirve.
    if (verified.termsVersion === null) throw new LumenError('ACCOUNT_NOT_FOUND');
    try {
      return await this.register(verified, req.device);
    } catch (error) {
      // Dos altas a la vez con el mismo contacto: la segunda entra en la cuenta de la primera.
      const created = isUniqueViolation(error) && (await this.accountFor(verified.contactDigest));
      if (!created) throw error;
      return this.enter(created, req.device, verified.contactDigest);
    }
  }

  /**
   * Con la cuenta congelada también se entra: la sesión solo sirve para reactivarla (NUC-25). Sin
   * esto, quien pierde la sesión desde la que congeló no podría volver nunca.
   */
  private async enter(
    accountId: string,
    device: DeviceInfo,
    contactDigest: string,
  ): Promise<AuthResult> {
    if (await this.secondFactor.isEnabled(accountId))
      return this.askSecondFactor(accountId, device);
    return this.signIn(accountId, device, async (tx) => {
      const [own] = await tx
        .select({ accountId: contacts.accountId })
        .from(contacts)
        .where(eq(contacts.digest, contactDigest));
      return own?.accountId === accountId;
    });
  }

  async completeSecondFactor(pendingId: string, password: string): Promise<AuthResult> {
    const pending = await this.takePending(pendingId);
    await this.secondFactor.check(pending.accountId, password).catch(async (error: unknown) => {
      // Sin sitio para comprobarla, o en plena espera, no se ha mirado: el intento no cuenta (RES-06).
      if ((error as { code?: string }).code !== 'INVALID_CREDENTIALS') await this.refund(pendingId);
      throw error;
    });
    return this.signIn(
      pending.accountId,
      { name: pending.deviceName, platform: pending.platform as DeviceInfo['platform'] },
      // Se gasta al acertar: el mismo paso intermedio no abre dos sesiones.
      async (tx) => {
        const taken = await tx
          .delete(pendingLogins)
          .where(eq(pendingLogins.id, pendingId))
          .returning({ id: pendingLogins.id });
        return taken.length > 0;
      },
    );
  }

  /**
   * El navegador pregunta si el móvil ya ha contestado (D-290). La respuesta se recoge una vez: si
   * se pedía entrar, abre la sesión. Con los dos pasos, el código ya se había comprobado antes.
   */
  async claimApproval(requestId: string): Promise<ApprovalClaim> {
    const approval = await this.approvals.find(requestId);
    if (approval.status !== 'approved') return { status: approval.status };
    const { accountId, deviceName, kind, sealedChats: chats } = approval;
    if (kind === 'confirm') {
      await this.ctx.db.transaction((tx) => this.approvals.spend(tx, approval));
      return { status: 'approved', result: null, chats };
    }
    const result = await this.signIn(
      accountId!,
      { name: deviceName, platform: 'web' },
      (tx) => this.approvals.spend(tx, approval),
      kind === 'login' ? UNPROVEN_AT : null,
    );
    return { status: 'approved', result, chats };
  }

  /** La passkey ya combina posesión y biometría: no se pide la contraseña de dos pasos. */
  async signInWithPasskey(
    challengeId: string,
    response: unknown,
    device: DeviceInfo,
  ): Promise<AuthResult> {
    const { accountId, passkeyId } = await this.passkeys.authenticate(challengeId, response);
    return this.signIn(accountId, device, async (tx) => {
      const [own] = await tx
        .select({ id: passkeys.id })
        .from(passkeys)
        .where(eq(passkeys.id, passkeyId));
      return !!own;
    });
  }

  private async register(verified: VerifiedChallenge, device: DeviceInfo): Promise<AuthResult> {
    if (verified.termsVersion !== CURRENT_TERMS_VERSION || !verified.adultConfirmed) {
      throw new LumenError('VALIDATION_FAILED', undefined, [
        {
          path: 'termsVersion',
          message: 'Acepta los Términos y confirma que tienes 18 años o más.',
        },
      ]);
    }
    const [banned] = await this.ctx.db
      .select({ digest: closedContacts.digest })
      .from(closedContacts)
      .where(eq(closedContacts.digest, verified.contactDigest));
    if (banned) throw new LumenError('ACCOUNT_CLOSED');
    const now = this.ctx.clock.now();
    const accountId = uuidv7(now.getTime());
    await this.ctx.db.transaction(async (tx) => {
      await tx.insert(accounts).values({
        id: accountId,
        termsVersion: verified.termsVersion!,
        adultConfirmedAt: now,
        createdAt: now,
      });
      await tx.insert(contacts).values({
        digest: verified.contactDigest,
        accountId,
        channel: verified.contact.channel,
        sealedValue: seal(this.ctx.keys, `contact:${accountId}`, verified.contact.destination),
        createdAt: now,
      });
      await tx.insert(consents).values({
        accountId,
        purpose: 'terms',
        granted: true,
        version: verified.termsVersion!,
        decidedAt: now,
      });
    });
    return { ...(await this.signIn(accountId, device)), created: true };
  }

  /** Abre una sesión nueva en el dispositivo y devuelve la cuenta. */
  private async signIn(
    accountId: string,
    device: DeviceInfo,
    proof?: (tx: IdentityTx) => Promise<boolean>,
    confirmedAt: Date | null = null,
  ) {
    const tokens = await this.sessions.open(accountId, device, proof, confirmedAt);
    return {
      status: 'authenticated' as const,
      created: false,
      account: await describeAccount(this.ctx, accountId),
      tokens,
    };
  }

  private async askSecondFactor(accountId: string, device: DeviceInfo): Promise<AuthResult> {
    const id = randomToken(24);
    await this.ctx.db.insert(pendingLogins).values({
      id,
      accountId,
      deviceName: device.name,
      platform: device.platform,
      expiresAt: addSeconds(this.ctx.clock.now(), PENDING_TTL_SECONDS),
    });
    return {
      status: 'second_factor_required',
      pendingId: id,
      hint: await this.secondFactor.hint(accountId),
      // Quien olvidó la contraseña lo necesita para recuperarla, y ya ha probado que el contacto es suyo.
      username: (await findAccount(this.ctx, accountId)).username,
    };
  }

  /**
   * Gasta un intento antes de comprobar nada, en una sola sentencia: varias peticiones a la vez no
   * pueden probar más contraseñas de las permitidas.
   */
  private async takePending(pendingId: string) {
    const [pending] = await this.ctx.db
      .update(pendingLogins)
      .set({ attempts: sql`${pendingLogins.attempts} + 1` })
      .where(and(eq(pendingLogins.id, pendingId), lt(pendingLogins.attempts, PENDING_MAX_ATTEMPTS)))
      .returning();
    // Gastado, agotado o inexistente: hay que empezar de nuevo, no repetir la contraseña.
    if (!pending) throw new LumenError('CHALLENGE_EXPIRED');
    if (pending.expiresAt <= this.ctx.clock.now()) throw new LumenError('CHALLENGE_EXPIRED');
    return pending;
  }

  private async refund(pendingId: string): Promise<void> {
    await this.ctx.db
      .update(pendingLogins)
      .set({ attempts: sql`${pendingLogins.attempts} - 1` })
      .where(eq(pendingLogins.id, pendingId));
  }

  private async accountFor(contactDigest: string): Promise<string | undefined> {
    const [row] = await this.ctx.db
      .select({ accountId: contacts.accountId })
      .from(contacts)
      .where(eq(contacts.digest, contactDigest));
    return row?.accountId;
  }
}
