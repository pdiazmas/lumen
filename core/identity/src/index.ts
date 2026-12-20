import { initCrypto } from '@lumen/crypto';
import { AccessService } from './access';
import type { IdentityContext } from './context';
import { OtpService } from './otp';
import { PasskeyService } from './passkeys';
import { SecondFactorService } from './second-factor';
import { SessionService } from './sessions';
import { UsernameService } from './usernames';
import { VerificationService } from './verification';

export * from './context';
export { FakeIdentityVerifier, type FakeOutcome } from './adapters/fake-verifier';
export { describeAccount } from './accounts';
export type { Principal } from './sessions';
export * as identitySchema from './schema';

/** Carpeta con las migraciones SQL del esquema `identity`. */
export const IDENTITY_MIGRATIONS = `${__dirname}/../drizzle`;

/** Crea los servicios de identidad. Inicializa libsodium antes de nada. */
export async function createIdentity(ctx: IdentityContext) {
  await initCrypto();
  const otp = new OtpService(ctx);
  const sessions = new SessionService(ctx);
  const secondFactor = new SecondFactorService(ctx);
  const passkeys = new PasskeyService(ctx);
  return {
    ctx,
    otp,
    sessions,
    secondFactor,
    passkeys,
    usernames: new UsernameService(ctx),
    verification: new VerificationService(ctx),
    access: new AccessService(ctx, otp, sessions, secondFactor, passkeys),
  };
}
export type Identity = Awaited<ReturnType<typeof createIdentity>>;
