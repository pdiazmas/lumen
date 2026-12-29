import { initCrypto } from '@lumen/crypto';
import { AccessService } from './access';
import { ApprovalService } from './approvals';
import { BlockService } from './blocks';
import { identityCenterSource } from './center';
import { ConfirmationService } from './confirmation';
import { ContactService } from './contacts';
import { ConsentService } from './consents';
import { DirectoryService } from './directory';
import type { IdentityContext } from './context';
import { EmergencyService } from './emergency';
import { InvitationService } from './invitations';
import { ModeService } from './modes';
import { NotificationPrefsService } from './notification-prefs';
import { OtpService } from './otp';
import { PasskeyService } from './passkeys';
import { PlusService } from './plus';
import { RetentionService } from './retention';
import { PrivacyService } from './privacy';
import { PushTokenService } from './push-tokens';
import { RecoveryService } from './recovery';
import { SecondFactorService } from './second-factor';
import { SessionService } from './sessions';
import { StaffViewService } from './staff-view';
import { UsernameService } from './usernames';
import { VerificationService } from './verification';

export * from './context';
export { FakeIdentityVerifier, type FakeOutcome } from './adapters/fake-verifier';
export { acceptTerms, describeAccount } from './accounts';
export { modeChange } from './modes';
export { IDENTITY_COPY } from './privacy';
export type { PushTarget } from './push-tokens';
export type { Principal } from './sessions';
export type { StaffAccountView } from './staff-view';
export * as identitySchema from './schema';
export { IDENTITY_RETENTION_DAYS } from './retention';
export { CONFIRMATION_TTL_SECONDS } from './confirmation';

/** Carpeta con las migraciones SQL del esquema `identity`. */
export const IDENTITY_MIGRATIONS = `${__dirname}/../drizzle`;

/** Crea los servicios de identidad. Inicializa libsodium antes de nada. */
export async function createIdentity(ctx: IdentityContext) {
  await initCrypto();
  const otp = new OtpService(ctx);
  const sessions = new SessionService(ctx);
  const secondFactor = new SecondFactorService(ctx);
  const passkeys = new PasskeyService(ctx);
  const modes = new ModeService(ctx);
  const consents = new ConsentService(ctx);
  const approvals = new ApprovalService(ctx);
  const access = new AccessService(ctx, otp, sessions, secondFactor, passkeys, approvals);
  const directory = new DirectoryService(ctx);
  const plus = new PlusService(ctx);
  const blocks = new BlockService(ctx);
  const notificationPrefs = new NotificationPrefsService(ctx);
  const pushTokens = new PushTokenService(ctx);
  const confirmation = new ConfirmationService(ctx, otp);
  const recovery = new RecoveryService(ctx, sessions, confirmation);
  return {
    ctx,
    otp,
    sessions,
    secondFactor,
    passkeys,
    usernames: new UsernameService(ctx),
    verification: new VerificationService(ctx),
    modes,
    consents,
    privacy: new PrivacyService(
      ctx,
      modes,
      consents,
      sessions,
      passkeys,
      plus,
      blocks,
      notificationPrefs,
      secondFactor,
    ),
    access,
    /** Aprobar desde el móvil lo que pide un navegador (D-290). */
    approvals,
    blocks,
    directory,
    /** LUMEN Plus por niveles (NUC-21). */
    plus,
    /** Invitaciones con recompensa (TRV-13). */
    invitations: new InvitationService(ctx, directory, blocks),
    notificationPrefs,
    pushTokens,
    /** Correo y teléfono con los que se entra. */
    contacts: new ContactService(ctx, otp),
    emergency: new EmergencyService(ctx, sessions, passkeys, secondFactor),
    recovery,
    /** Confirmar la identidad antes de una acción delicada (EST-60). */
    confirmation,
    /** Lo que ve y hace el personal en el panel interno (TRV-11, TRV-22). */
    staff: new StaffViewService(ctx, sessions, recovery, plus),
    /** Avisos de seguridad para el centro de avisos (TRV-04). */
    center: identityCenterSource(ctx),
    /** Plazos de conservación (SEC-32). */
    retention: new RetentionService(ctx),
  };
}
export type Identity = Awaited<ReturnType<typeof createIdentity>>;
