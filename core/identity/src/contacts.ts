import {
  LumenError,
  type AccountContactInfo,
  type Destination,
  type Locale,
  type OtpStartResponse,
} from '@lumen/contracts';
import { and, eq, isNull } from 'drizzle-orm';
import { accountContacts, openContact, tellContacts } from './accounts';
import { dropContact } from './contact-history';
import type { IdentityContext } from './context';
import { isUniqueViolation, lockAccount, type IdentityTx } from './db';
import type { OtpService } from './otp';
import { contacts, sessions } from './schema';
import { seal } from './sealing';
import type { Principal } from './sessions';

type ContactRow = typeof contacts.$inferSelect;

/** Los contactos de una clase, y los demás. */
const split = (
  rows: ContactRow[],
  channel: Destination['channel'],
): [ContactRow[], ContactRow[]] => [
  rows.filter((c) => c.channel === channel),
  rows.filter((c) => c.channel !== channel),
];

/**
 * Correo y teléfono con los que se entra: uno de cada, y siempre al menos uno. Uno nuevo se
 * comprueba con un código antes de guardarlo, y al que deja de valer se le avisa.
 */
export class ContactService {
  constructor(
    private readonly ctx: IdentityContext,
    private readonly otp: OtpService,
  ) {}

  async list(accountId: string): Promise<AccountContactInfo[]> {
    const own = await accountContacts(this.ctx, accountId);
    return own.map(({ channel, value }) => ({ channel, destination: value }));
  }

  start(contact: Destination, language?: Locale): Promise<OtpStartResponse> {
    return this.otp.start({ contact, language }, 'contact');
  }

  /**
   * Guarda el contacto comprobado en lugar del que hubiera de su clase. Se avisa al que sale y a
   * los demás: si no ha sido su dueño, aún está a tiempo de recuperar la cuenta.
   */
  async verify(principal: Principal, challengeId: string, code: string, language?: Locale) {
    const { accountId } = principal;
    const { contact, contactDigest } = await this.otp.verify(challengeId, code, 'contact');
    const now = this.ctx.clock.now();
    let before: ContactRow[];
    try {
      before = await this.ctx.db.transaction(async (tx) => {
        const own = await this.own(tx, principal);
        if (own.some((c) => c.digest === contactDigest)) return [];
        const replaced = own.find((c) => c.channel === contact.channel);
        if (replaced) await dropContact(tx, replaced, now);
        await tx.insert(contacts).values({
          digest: contactDigest,
          accountId,
          channel: contact.channel,
          sealedValue: seal(this.ctx.keys, `contact:${accountId}`, contact.destination),
          createdAt: now,
        });
        return own;
      });
    } catch (error) {
      // El contacto es de otra cuenta. Quien pregunta ya ha demostrado que es suyo.
      if (isUniqueViolation(error)) throw new LumenError('CONFLICT');
      throw error;
    }
    const [removed, others] = split(before, contact.channel);
    await this.notify(removed, 'contact_removed', language);
    await this.notify(others, 'contact_added', language);
  }

  async remove(principal: Principal, channel: Destination['channel'], language?: Locale) {
    const removed = await this.ctx.db.transaction(async (tx) => {
      const own = await this.own(tx, principal);
      const [chosen] = split(own, channel);
      if (!chosen[0]) throw new LumenError('NOT_FOUND');
      // Sin ningún contacto no se podría volver a entrar.
      if (own.length === 1) throw new LumenError('CONFLICT');
      await dropContact(tx, chosen[0], this.ctx.clock.now());
      return chosen;
    });
    await this.notify(removed, 'contact_removed', language);
  }

  /**
   * Los contactos de la cuenta, con la cuenta bloqueada: dos cambios a la vez van de uno en uno. Si
   * mientras tanto se ha cerrado la sesión, porque su dueño la ha recuperado, no se cambia nada.
   */
  private async own(tx: IdentityTx, { accountId, sessionId }: Principal): Promise<ContactRow[]> {
    await lockAccount(tx, accountId);
    const [open] = await tx
      .select({ id: sessions.id })
      .from(sessions)
      .where(and(eq(sessions.id, sessionId), isNull(sessions.revokedAt)));
    if (!open) throw new LumenError('UNAUTHENTICATED');
    return tx.select().from(contacts).where(eq(contacts.accountId, accountId));
  }

  /** El cambio ya está hecho: que falle el aviso no lo deshace. */
  private async notify(to: ContactRow[], template: string, language?: Locale) {
    const open = to.map((row) => openContact(this.ctx, row));
    await tellContacts(this.ctx, open, template, {}, language).catch(() => undefined);
  }
}
