import { LumenError, type Passkey } from '@lumen/contracts';
import { randomToken } from '@lumen/crypto';
import { assertionCredentialId, verifyAssertion, verifyRegistration } from '@lumen/crypto/webauthn';
import { generateAuthenticationOptions, generateRegistrationOptions } from '@simplewebauthn/server';
import { and, eq, gt } from 'drizzle-orm';
import { assertActive, findAccount, tellAccessChanged } from './accounts';
import { addSeconds, type IdentityContext } from './context';
import { isUniqueViolation, lockAccount } from './db';
import { passkeys, webauthnChallenges } from './schema';
import { assertOpen } from './sessions';

const CHALLENGE_TTL_SECONDS = 300;
const encoder = new TextEncoder();

type ChallengeKind = 'register' | 'login';

/** Passkeys (WebAuthn): varias por cuenta, siempre con verificación del usuario (NUC-03). */
export class PasskeyService {
  constructor(private readonly ctx: IdentityContext) {}

  async registrationOptions(accountId: string) {
    const account = await findAccount(this.ctx, accountId);
    const existing = await this.list(accountId);
    const options = await generateRegistrationOptions({
      rpName: this.ctx.webauthn.rpName,
      rpID: this.ctx.webauthn.rpId,
      userID: encoder.encode(account.id),
      userName: account.username ?? account.id,
      userDisplayName: account.displayName ?? undefined,
      attestationType: 'none',
      excludeCredentials: existing.map((p) => ({ id: p.id })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
    const challengeId = await this.saveChallenge('register', options.challenge, accountId);
    return { challengeId, options: options as unknown as Record<string, unknown> };
  }

  async register(
    accountId: string,
    challengeId: string,
    name: string,
    response: unknown,
    /** La sesión que la da de alta, que tiene que seguir abierta al guardarla. */
    sessionId?: string,
  ): Promise<Passkey> {
    const challenge = await this.takeChallenge(challengeId, 'register', accountId);
    const info = await verifyRegistration(this.ctx.webauthn, challenge, response);
    if (!info) throw new LumenError('INVALID_CREDENTIALS');

    const { credential } = info;
    const now = this.ctx.clock.now();
    const row = {
      id: credential.id,
      accountId,
      name,
      publicKey: credential.publicKey,
      counter: credential.counter,
      transports: credential.transports ?? [],
      createdAt: now,
    };
    try {
      await this.ctx.db.transaction(async (tx) => {
        await lockAccount(tx, accountId);
        if (sessionId) await assertOpen(tx, sessionId);
        await tx.insert(passkeys).values(row);
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new LumenError('CONFLICT');
      throw error;
    }
    await tellAccessChanged(this.ctx, accountId);
    return { id: credential.id, name, createdAt: now.toISOString(), lastUsedAt: null };
  }

  async loginOptions() {
    const options = await generateAuthenticationOptions({
      rpID: this.ctx.webauthn.rpId,
      userVerification: 'required',
    });
    const challengeId = await this.saveChallenge('login', options.challenge, null);
    return { challengeId, options: options as unknown as Record<string, unknown> };
  }

  /** Comprueba la firma y devuelve la cuenta dueña de la passkey. */
  async authenticate(
    challengeId: string,
    response: unknown,
  ): Promise<{ accountId: string; passkeyId: string }> {
    const challenge = await this.takeChallenge(challengeId, 'login', null);
    const [stored] = await this.ctx.db
      .select()
      .from(passkeys)
      .where(eq(passkeys.id, assertionCredentialId(response)));
    if (!stored) throw new LumenError('INVALID_CREDENTIALS');

    const counter = await verifyAssertion(this.ctx.webauthn, challenge, response, stored);
    if (counter === null) throw new LumenError('INVALID_CREDENTIALS');

    await this.ctx.db
      .update(passkeys)
      .set({ counter, lastUsedAt: this.ctx.clock.now() })
      .where(eq(passkeys.id, stored.id));
    return { accountId: stored.accountId, passkeyId: stored.id };
  }

  async list(accountId: string): Promise<Passkey[]> {
    const rows = await this.ctx.db.select().from(passkeys).where(eq(passkeys.accountId, accountId));
    return rows.map((p) => ({
      id: p.id,
      name: p.name,
      createdAt: p.createdAt.toISOString(),
      lastUsedAt: p.lastUsedAt?.toISOString() ?? null,
    }));
  }

  /** Con la cuenta congelada no se quita: es una de las dos pruebas que la reactivan (NUC-25). */
  async remove(accountId: string, passkeyId: string, sessionId?: string): Promise<void> {
    await this.ctx.db.transaction(async (tx) => {
      assertActive(await lockAccount(tx, accountId));
      if (sessionId) await assertOpen(tx, sessionId);
      const removed = await tx
        .delete(passkeys)
        .where(and(eq(passkeys.id, passkeyId), eq(passkeys.accountId, accountId)))
        .returning({ id: passkeys.id });
      if (removed.length === 0) throw new LumenError('NOT_FOUND');
    });
    await tellAccessChanged(this.ctx, accountId);
  }

  private async saveChallenge(kind: ChallengeKind, challenge: string, accountId: string | null) {
    const id = randomToken(24);
    await this.ctx.db.insert(webauthnChallenges).values({
      id,
      kind,
      accountId,
      challenge,
      expiresAt: addSeconds(this.ctx.clock.now(), CHALLENGE_TTL_SECONDS),
    });
    return id;
  }

  /** Los retos se usan una sola vez: se borran al leerlos. */
  private async takeChallenge(
    id: string,
    kind: ChallengeKind,
    accountId: string | null,
  ): Promise<string> {
    const [row] = await this.ctx.db
      .delete(webauthnChallenges)
      .where(
        and(
          eq(webauthnChallenges.id, id),
          eq(webauthnChallenges.kind, kind),
          gt(webauthnChallenges.expiresAt, this.ctx.clock.now()),
        ),
      )
      .returning();
    if (!row || row.accountId !== accountId) throw new LumenError('CHALLENGE_EXPIRED');
    return row.challenge;
  }
}
