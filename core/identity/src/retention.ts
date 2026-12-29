import { and, eq, inArray, isNotNull, isNull, lt, notInArray, or } from 'drizzle-orm';
import { REFRESH_TTL_SECONDS } from './sessions';
import { addSeconds, type IdentityContext } from './context';
import {
  approvals,
  closedContacts,
  otpChallenges,
  pendingLogins,
  previousUsernames,
  pushLinks,
  pushTokens,
  recoveries,
  removedContacts,
  sessions,
  sessionTokens,
  verifications,
  usedPerks,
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
  /** Recuperaciones de cuenta, desde que se empezaron. */
  recoveries: 90,
  /** Contactos quitados: lo que puede tardar en deshacerse el cambio, más la propia recuperación. */
  removedContacts: 40,
  /** @usuario anteriores: lo que sirven para recuperar la cuenta. */
  previousUsernames: 30,
  /** Huellas de los contactos de cuentas cerradas y borradas. */
  closedContacts: 365,
  /** Huellas de quien ya usó el mes gratis o una invitación y borró la cuenta. */
  usedPerks: 365,
  /** Comprobaciones de identidad ya decididas; el resultado queda en la cuenta. */
  verifications: 365,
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
    await db.delete(approvals).where(lt(approvals.expiresAt, now));
    await db.delete(pendingLogins).where(lt(pendingLogins.expiresAt, now));
    await db.delete(webauthnChallenges).where(lt(webauthnChallenges.expiresAt, now));
    await db
      .delete(sessionTokens)
      .where(lt(sessionTokens.expiresAt, before(IDENTITY_RETENTION_DAYS.tokens)));
    await db.delete(pushLinks).where(lt(pushLinks.expiresAt, now));
    // Una sesión cerrada ya no recibe avisos, aunque quede en el historial.
    await db
      .delete(pushTokens)
      .where(
        inArray(
          pushTokens.sessionId,
          db.select({ id: sessions.id }).from(sessions).where(isNotNull(sessions.revokedAt)),
        ),
      );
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
    await db
      .delete(recoveries)
      .where(lt(recoveries.createdAt, before(IDENTITY_RETENTION_DAYS.recoveries)));
    await db.delete(removedContacts).where(
      and(
        lt(removedContacts.removedAt, before(IDENTITY_RETENTION_DAYS.removedContacts)),
        // Con una recuperación abierta aún pueden hacer falta: la revisión a mano puede tardar.
        notInArray(
          removedContacts.accountId,
          db
            .select({ id: recoveries.accountId })
            .from(recoveries)
            // Una recién empezada no cuenta: cualquiera puede empezarla sin sesión.
            .where(
              or(
                eq(recoveries.status, 'waiting'),
                and(
                  eq(recoveries.status, 'verifying'),
                  inArray(
                    recoveries.verificationId,
                    db.select({ id: verifications.id }).from(verifications),
                  ),
                ),
              ),
            ),
        ),
      ),
    );
    await db
      .delete(previousUsernames)
      .where(lt(previousUsernames.changedAt, before(IDENTITY_RETENTION_DAYS.previousUsernames)));
    await db
      .delete(closedContacts)
      .where(lt(closedContacts.deletedAt, before(IDENTITY_RETENTION_DAYS.closedContacts)));
    await db
      .delete(usedPerks)
      .where(lt(usedPerks.deletedAt, before(IDENTITY_RETENTION_DAYS.usedPerks)));
    // Las que esperan revisión manual no se tocan: aún hay que decidirlas.
    await db
      .delete(verifications)
      .where(
        and(
          lt(verifications.createdAt, before(IDENTITY_RETENTION_DAYS.verifications)),
          notInArray(verifications.status, ['needs_review']),
        ),
      );
  }
}
