import {
  LumenError,
  type AccountContactInfo,
  type Destination,
  type Locale,
  type OtpStartResponse,
} from '@lumen/contracts';
import { and, eq } from 'drizzle-orm';
import { accountContacts } from './accounts';
import type { IdentityContext } from './context';
import { isUniqueViolation, lockAccount } from './db';
import type { OtpService } from './otp';
import { contacts } from './schema';
import { seal } from './sealing';

const senderChannel = (channel: Destination['channel']) => (channel === 'phone' ? 'sms' : 'email');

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

  /** Guarda el contacto comprobado en lugar del que hubiera de su clase. */
  async verify(accountId: string, challengeId: string, code: string, language?: Locale) {
    const { contact, contactDigest } = await this.otp.verify(challengeId, code, 'contact');
    const before = await accountContacts(this.ctx, accountId);
    const replaced = before.find((c) => c.channel === contact.channel);
    try {
      await this.ctx.db.transaction(async (tx) => {
        await lockAccount(tx, accountId);
        await tx.delete(contacts).where(this.of(accountId, contact.channel));
        await tx.insert(contacts).values({
          digest: contactDigest,
          accountId,
          channel: contact.channel,
          sealedValue: seal(this.ctx.keys, `contact:${accountId}`, contact.destination),
          createdAt: this.ctx.clock.now(),
        });
      });
    } catch (error) {
      // El contacto es de otra cuenta. Quien pregunta ya ha demostrado que es suyo.
      if (isUniqueViolation(error)) throw new LumenError('CONFLICT');
      throw error;
    }
    if (replaced && replaced.value !== contact.destination) await this.notify(replaced, language);
  }

  async remove(accountId: string, channel: Destination['channel'], language?: Locale) {
    const before = await accountContacts(this.ctx, accountId);
    await this.ctx.db.transaction(async (tx) => {
      await lockAccount(tx, accountId);
      const own = await tx
        .select({ channel: contacts.channel })
        .from(contacts)
        .where(eq(contacts.accountId, accountId));
      if (!own.some((c) => c.channel === channel)) throw new LumenError('NOT_FOUND');
      // Sin ningún contacto no se podría volver a entrar.
      if (own.length === 1) throw new LumenError('CONFLICT');
      await tx.delete(contacts).where(this.of(accountId, channel));
    });
    await this.notify(
      before.find((c) => c.channel === channel)!,
      language,
    );
  }

  private of(accountId: string, channel: Destination['channel']) {
    return and(eq(contacts.accountId, accountId), eq(contacts.channel, channel));
  }

  /** Avisa al contacto que deja de valer. El cambio ya está hecho: que falle el aviso no lo deshace. */
  private async notify(
    contact: { channel: Destination['channel']; value: string },
    language?: Locale,
  ) {
    const to = {
      channel: senderChannel(contact.channel),
      address: contact.value,
      language,
    } as const;
    await this.ctx.sender.send(to, 'contact_removed', {}).catch(() => undefined);
  }
}
