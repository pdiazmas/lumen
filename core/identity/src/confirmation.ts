import { LumenError, type Destination, type Locale, type OtpStartResponse } from '@lumen/contracts';
import { and, eq } from 'drizzle-orm';
import { accountContacts } from './accounts';
import { addSeconds, type IdentityContext } from './context';
import type { OtpService } from './otp';
import { contacts, sessions } from './schema';
import type { Principal } from './sessions';

/** Lo que dura una confirmación: tiempo de sobra para la acción, poco para una sesión robada. */
export const CONFIRMATION_TTL_SECONDS = 10 * 60;

export interface ConfirmationStart extends OtpStartResponse {
  channel: Destination['channel'];
}

/**
 * Confirmar que quien tiene la sesión es su dueño antes de una acción delicada (EST-60, SEG-03):
 * un código al correo o al teléfono de la cuenta. Una sesión recién abierta ya cuenta, porque
 * acaba de pasar por lo mismo.
 */
export class ConfirmationService {
  constructor(
    private readonly ctx: IdentityContext,
    private readonly otp: OtpService,
  ) {}

  /** Envía el código al primer contacto de la cuenta por el que este servidor puede escribir. */
  async start(principal: Principal, language?: Locale): Promise<ConfirmationStart> {
    const reachable = new Set(this.otp.methods().channels);
    const known = await accountContacts(this.ctx, principal.accountId);
    const contact = known.find((c) => reachable.has(c.channel));
    if (!contact) throw new LumenError('CONFLICT');
    const destination = { channel: contact.channel, destination: contact.value } as Destination;
    const started = await this.otp.start({ contact: destination, language }, 'confirm');
    return { ...started, channel: contact.channel };
  }

  /** El código tiene que ser de un contacto de esta misma cuenta. */
  async confirm(principal: Principal, challengeId: string, code: string): Promise<void> {
    const verified = await this.otp.verify(challengeId, code, 'confirm');
    const [own] = await this.ctx.db
      .select({ digest: contacts.digest })
      .from(contacts)
      .where(
        and(
          eq(contacts.digest, verified.contactDigest),
          eq(contacts.accountId, principal.accountId),
        ),
      );
    if (!own) throw new LumenError('INVALID_CREDENTIALS');
    await this.ctx.db
      .update(sessions)
      .set({ confirmedAt: this.ctx.clock.now() })
      .where(eq(sessions.id, principal.sessionId));
  }

  async assertRecent(principal: Principal): Promise<void> {
    const [session] = await this.ctx.db
      .select({ createdAt: sessions.createdAt, confirmedAt: sessions.confirmedAt })
      .from(sessions)
      .where(eq(sessions.id, principal.sessionId));
    const last = session?.confirmedAt ?? session?.createdAt;
    if (!last || addSeconds(last, CONFIRMATION_TTL_SECONDS) <= this.ctx.clock.now())
      throw new LumenError('CONFIRMATION_REQUIRED');
  }
}
