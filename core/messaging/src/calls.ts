import { LumenError } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, eq, gt, lte } from 'drizzle-orm';
import type { MessagingContext } from './context';
import { calls } from './schema';

/** Una sala sirve 24 horas: después hay que crear otra llamada o enlace. */
export const CALL_TTL_MS = 24 * 3_600_000;

/**
 * Salas de llamada. El servidor no sabe quién está invitado (eso va por el chat cifrado): da pase
 * a cualquier cuenta activa con el id de una sala viva, salvo si hay un bloqueo con quien la creó.
 * Sin la clave de la llamada, el pase solo deja ver datos cifrados.
 */
export class CallService {
  constructor(private readonly ctx: MessagingContext) {}

  async create(hostId: string): Promise<string> {
    if (!(await this.ctx.identity.isActive(hostId))) throw new LumenError('NOT_FOUND');
    const id = uuidv7();
    await this.ctx.db.insert(calls).values({ id, hostId, createdAt: this.ctx.clock.now() });
    return id;
  }

  async join(callId: string, accountId: string): Promise<{ url: string; token: string }> {
    const [call] = await this.ctx.db
      .select()
      .from(calls)
      .where(and(eq(calls.id, callId), gt(calls.createdAt, this.expiredBefore())));
    const allowed =
      call &&
      (await this.ctx.identity.isActive(accountId)) &&
      !(await this.ctx.identity.isBlockedBetween(call.hostId, accountId));
    if (!allowed) throw new LumenError('NOT_FOUND');
    return { url: this.ctx.media.url, token: await this.ctx.media.joinToken(callId, accountId) };
  }

  async purgeExpired(): Promise<void> {
    await this.ctx.db.delete(calls).where(lte(calls.createdAt, this.expiredBefore()));
  }

  async removeOf(accountId: string): Promise<void> {
    await this.ctx.db.delete(calls).where(eq(calls.hostId, accountId));
  }

  private expiredBefore() {
    return new Date(this.ctx.clock.now().getTime() - CALL_TTL_MS);
  }
}
