import {
  LumenError,
  PUSH_LINK_ALPHABET,
  type Locale,
  type PushLinkClaim,
  type PushLinkCode,
  type PushToken,
  type WebPushSubscription,
} from '@lumen/contracts';
import { and, eq, gt, isNull, ne } from 'drizzle-orm';
import { randomInt } from 'node:crypto';
import { addSeconds, type IdentityContext } from './context';
import { pushLinks, pushTokens, sessions } from './schema';
import { digestOf } from './sealing';
import type { Principal } from './sessions';

/** Da tiempo a añadir la web a la pantalla de inicio sin prisas. */
const LINK_SECONDS = 30 * 60;
const LINK_LENGTH = 8;

export interface PushTarget {
  sessionId: string;
  accountId: string;
  /** La dirección del iPhone en Apple o, con `webKeys`, la del navegador. */
  token: string;
  webKeys: WebPushSubscription['keys'] | null;
  language: Locale;
  /** De cuándo es el último aviso que se le mandó. */
  noticedAt: Date;
}

/** A qué móviles se mandan avisos con la app cerrada (NUC-16): uno por sesión, mientras siga abierta. */
export class PushTokenService {
  constructor(private readonly ctx: IdentityContext) {}

  register(me: Principal, { token, language }: PushToken): Promise<void> {
    return this.save({ sessionId: me.sessionId, token, webKeys: null, language });
  }

  /** Código para que la web de avisos de ese mismo móvil reciba los de esta sesión (D-287). */
  async offer(me: Principal): Promise<PushLinkCode> {
    const code = Array.from(
      { length: LINK_LENGTH },
      () => PUSH_LINK_ALPHABET[randomInt(PUSH_LINK_ALPHABET.length)],
    ).join('');
    const link = {
      digest: this.digest(code),
      expiresAt: addSeconds(this.ctx.clock.now(), LINK_SECONDS),
    };
    await this.ctx.db
      .insert(pushLinks)
      .values({ sessionId: me.sessionId, ...link })
      .onConflictDoUpdate({ target: pushLinks.sessionId, set: link });
    return { code, expiresAt: link.expiresAt.toISOString() };
  }

  /** La web de avisos trae el código. No tiene sesión: lo único que consigue es recibirlos. */
  async claim({ code, subscription, language }: PushLinkClaim): Promise<PushTarget> {
    const [link] = await this.ctx.db
      .delete(pushLinks)
      .where(
        and(eq(pushLinks.digest, this.digest(code)), gt(pushLinks.expiresAt, this.ctx.clock.now())),
      )
      .returning({ sessionId: pushLinks.sessionId });
    if (!link) throw new LumenError('NOT_FOUND');
    const { endpoint: token, keys: webKeys } = subscription;
    await this.save({ sessionId: link.sessionId, token, webKeys, language });
    const [target] = await this.targets(link.sessionId);
    if (!target) throw new LumenError('NOT_FOUND');
    return target;
  }

  private digest(code: string): string {
    return digestOf(this.ctx.keys, 'push-link', code);
  }

  private async save(row: Omit<typeof pushTokens.$inferInsert, 'noticedAt'>): Promise<void> {
    const { sessionId, ...address } = row;
    await this.ctx.db.transaction(async (tx) => {
      // Un móvil que cambia de cuenta deja de recibir los avisos de la anterior.
      await tx
        .delete(pushTokens)
        .where(and(eq(pushTokens.token, row.token), ne(pushTokens.sessionId, sessionId)));
      await tx
        .insert(pushTokens)
        .values({ ...row, noticedAt: this.ctx.clock.now() })
        .onConflictDoUpdate({ target: pushTokens.sessionId, set: address });
    });
  }

  /** Las sesiones abiertas que reciben avisos, o solo una. */
  async targets(sessionId?: string): Promise<PushTarget[]> {
    return this.ctx.db
      .select({
        sessionId: pushTokens.sessionId,
        accountId: sessions.accountId,
        token: pushTokens.token,
        webKeys: pushTokens.webKeys,
        language: pushTokens.language,
        noticedAt: pushTokens.noticedAt,
      })
      .from(pushTokens)
      .innerJoin(sessions, eq(sessions.id, pushTokens.sessionId))
      .where(
        and(
          isNull(sessions.revokedAt),
          sessionId === undefined ? undefined : eq(pushTokens.sessionId, sessionId),
        ),
      );
  }

  async noticed(sessionId: string, at: Date): Promise<void> {
    await this.ctx.db
      .update(pushTokens)
      .set({ noticedAt: at })
      .where(eq(pushTokens.sessionId, sessionId));
  }

  /** La app se ha quitado de ese móvil, o la persona ya no quiere avisos. */
  async forget(sessionId: string): Promise<void> {
    await this.ctx.db.delete(pushTokens).where(eq(pushTokens.sessionId, sessionId));
  }
}
