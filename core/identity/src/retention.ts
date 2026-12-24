import { and, isNotNull, isNull, lt } from 'drizzle-orm';
import { REFRESH_TTL_SECONDS } from './sessions';
import { addSeconds, type IdentityContext } from './context';
import {
  otpChallenges,
  pendingLogins,
  sessions,
  sessionTokens,
  webauthnChallenges,
} from './schema';

const DAY = 24 * 3600;

/**
 * Plazos de conservación de la identidad (SEC-32), en días. Lo que caduca se borra en cuanto deja
 * de servir; los códigos se guardan un día más porque cuentan para el límite de intentos.
 */
export const IDENTITY_RETENTION_DAYS = {
  /** Códigos de un solo uso, tras caducar. */
  otp: 1,
  /** Tokens de sesión, tras caducar (los usados sirven hasta entonces para detectar robos). */
  tokens: 0,
  /** Sesiones cerradas: su historial de dispositivos. */
  closedSessions: 90,
} as const;

export class RetentionService {
  constructor(private readonly ctx: IdentityContext) {}

  /** Borra lo que ha pasado su plazo. Se llama cada hora desde el servidor. */
  async purgeExpired(): Promise<void> {
    const now = this.ctx.clock.now();
    const before = (days: number) => addSeconds(now, -days * DAY);
    const { db } = this.ctx;
    await db
      .delete(otpChallenges)
      .where(lt(otpChallenges.expiresAt, before(IDENTITY_RETENTION_DAYS.otp)));
    await db.delete(pendingLogins).where(lt(pendingLogins.expiresAt, now));
    await db.delete(webauthnChallenges).where(lt(webauthnChallenges.expiresAt, now));
    await db
      .delete(sessionTokens)
      .where(lt(sessionTokens.expiresAt, before(IDENTITY_RETENTION_DAYS.tokens)));
    // Una sesión sin actividad en todo lo que dura un refresco ya no puede renovarse: se cierra,
    // para que no salga como abierta ni reciba mensajes (EST-67).
    await db
      .update(sessions)
      .set({ revokedAt: now })
      .where(
        and(
          isNull(sessions.revokedAt),
          lt(sessions.lastSeenAt, addSeconds(now, -REFRESH_TTL_SECONDS)),
        ),
      );
    await db
      .delete(sessions)
      .where(
        and(
          isNotNull(sessions.revokedAt),
          lt(sessions.revokedAt, before(IDENTITY_RETENTION_DAYS.closedSessions)),
        ),
      );
  }
}
