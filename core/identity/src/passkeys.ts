import { LumenError, type Passkey } from '@lumen/contracts';
import { randomToken } from '@lumen/crypto';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { and, eq, gt } from 'drizzle-orm';
import { findAccount } from './accounts';
import { addSeconds, type IdentityContext } from './context';
import { passkeys, webauthnChallenges } from './schema';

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
  ): Promise<Passkey> {
    const challenge = await this.takeChallenge(challengeId, 'register', accountId);
    const result = await verifyRegistrationResponse({
      response: response as RegistrationResponseJSON,
      expectedChallenge: challenge,
      expectedOrigin: this.ctx.webauthn.origins,
      expectedRPID: this.ctx.webauthn.rpId,
      requireUserVerification: true,
    }).catch(() => ({ verified: false as const, registrationInfo: undefined }));
    if (!result.verified || !result.registrationInfo) throw new LumenError('INVALID_CREDENTIALS');

    const { credential } = result.registrationInfo;
    const now = this.ctx.clock.now();
    await this.ctx.db.insert(passkeys).values({
      id: credential.id,
      accountId,
      name,
      publicKey: credential.publicKey,
      counter: credential.counter,
      transports: credential.transports ?? [],
      createdAt: now,
    });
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
  async authenticate(challengeId: string, response: unknown): Promise<string> {
    const challenge = await this.takeChallenge(challengeId, 'login', null);
    const assertion = response as AuthenticationResponseJSON;
    const [stored] = await this.ctx.db
      .select()
      .from(passkeys)
      .where(eq(passkeys.id, String(assertion?.id)));
    if (!stored) throw new LumenError('INVALID_CREDENTIALS');

    const result = await verifyAuthenticationResponse({
      response: assertion,
      expectedChallenge: challenge,
      expectedOrigin: this.ctx.webauthn.origins,
      expectedRPID: this.ctx.webauthn.rpId,
      credential: {
        id: stored.id,
        publicKey: stored.publicKey,
        counter: stored.counter,
        transports: stored.transports,
      },
      requireUserVerification: true,
    }).catch(() => ({ verified: false as const, authenticationInfo: undefined }));
    if (!result.verified || !result.authenticationInfo) throw new LumenError('INVALID_CREDENTIALS');

    await this.ctx.db
      .update(passkeys)
      .set({ counter: result.authenticationInfo.newCounter, lastUsedAt: this.ctx.clock.now() })
      .where(eq(passkeys.id, stored.id));
    return stored.accountId;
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

  async remove(accountId: string, passkeyId: string): Promise<void> {
    const removed = await this.ctx.db
      .delete(passkeys)
      .where(and(eq(passkeys.id, passkeyId), eq(passkeys.accountId, accountId)))
      .returning({ id: passkeys.id });
    if (removed.length === 0) throw new LumenError('NOT_FOUND');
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
