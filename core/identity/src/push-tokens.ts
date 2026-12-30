import {
  LumenError,
  type Locale,
  type NoticeMailbox,
  type NoticeMailboxRequest,
  type PushSubscriptionRequest,
  type PushToken,
  type WaitingNotice,
  type WebPushSubscription,
} from '@lumen/contracts';
import { randomBytes } from 'node:crypto';
import { and, eq, isNull, ne, type SQL } from 'drizzle-orm';
import type { IdentityContext } from './context';
import { pushTokens, sessions } from './schema';
import { digestOf, seal, unseal } from './sealing';
import type { Principal } from './sessions';

const KEY_BYTES = 32;
const PREVIEW_KEY = 'push-preview';

type Waiting = NonNullable<WaitingNotice['notice']>;

export interface PushTarget {
  sessionId: string;
  accountId: string;
  kind: (typeof pushTokens.$inferSelect)['kind'];
  /** La dirección del móvil en Apple o en Google, la del navegador o la huella de la llave de quien los recoge. */
  token: string;
  webKeys: WebPushSubscription['keys'] | null;
  /** Con la que se cierra lo que enseña el aviso, si ese móvil sabe abrirlo (D-299). */
  previewKey: string | null;
  language: Locale;
  /** De cuándo es el último aviso que se le mandó. */
  noticedAt: Date;
}

/** A qué móviles se mandan avisos con la app cerrada (NUC-16): uno por sesión, mientras siga abierta. */
export class PushTokenService {
  constructor(private readonly ctx: IdentityContext) {}

  register(
    me: Principal,
    { token, via = 'apple', language, previewKey }: PushToken,
  ): Promise<void> {
    return this.save({
      sessionId: me.sessionId,
      kind: via,
      token,
      language,
      previewKey: previewKey ? seal(this.ctx.keys, PREVIEW_KEY, previewKey) : null,
    });
  }

  /** Los avisos van al navegador de esta sesión, cifrados con sus claves (D-294). */
  registerBrowser(
    me: Principal,
    { subscription: { endpoint, keys }, language }: PushSubscriptionRequest,
  ): Promise<void> {
    const { sessionId } = me;
    return this.save({ sessionId, kind: 'web', token: endpoint, webKeys: keys, language });
  }

  /** Un buzón para un móvil al que no se puede avisar: la llave nueva anula la anterior (D-293). */
  async openMailbox(me: Principal, { language }: NoticeMailboxRequest): Promise<NoticeMailbox> {
    const key = randomBytes(KEY_BYTES).toString('base64url');
    const token = this.digest(key);
    await this.save({ sessionId: me.sessionId, kind: 'mailbox', token, language });
    return { key };
  }

  /** De quién es el buzón de esa llave, si su sesión sigue abierta. */
  async mailbox(key: string): Promise<PushTarget> {
    const [target] = await this.find(eq(pushTokens.token, this.digest(key)));
    if (!target) throw new LumenError('NOT_FOUND');
    return target;
  }

  async leave(sessionId: string, notice: Omit<Waiting, 'at'>): Promise<void> {
    const waiting = { ...notice, at: this.ctx.clock.now().toISOString() };
    await this.ctx.db
      .update(pushTokens)
      .set({ waiting })
      .where(eq(pushTokens.sessionId, sessionId));
  }

  /** Lo que espera desde `after`. No se borra: si la respuesta se pierde, la siguiente lo trae. */
  async waiting(sessionId: string, after: Date): Promise<WaitingNotice> {
    const [row] = await this.ctx.db
      .select({ notice: pushTokens.waiting })
      .from(pushTokens)
      .where(eq(pushTokens.sessionId, sessionId));
    const notice = row?.notice ?? null;
    return { notice: notice && Date.parse(notice.at) > after.getTime() ? notice : null };
  }

  private digest(key: string): string {
    return digestOf(this.ctx.keys, 'notice-mailbox', key);
  }

  private async save(row: Omit<typeof pushTokens.$inferInsert, 'noticedAt'>): Promise<void> {
    // Lo de antes no se queda: un móvil que cambia de vía no arrastra claves ni avisos.
    const { sessionId, ...address } = { webKeys: null, previewKey: null, waiting: null, ...row };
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
  targets(sessionId?: string): Promise<PushTarget[]> {
    return this.find(sessionId === undefined ? undefined : eq(pushTokens.sessionId, sessionId));
  }

  private async find(which: SQL | undefined): Promise<PushTarget[]> {
    const rows = await this.ctx.db
      .select({
        sessionId: pushTokens.sessionId,
        accountId: sessions.accountId,
        kind: pushTokens.kind,
        token: pushTokens.token,
        webKeys: pushTokens.webKeys,
        previewKey: pushTokens.previewKey,
        language: pushTokens.language,
        noticedAt: pushTokens.noticedAt,
      })
      .from(pushTokens)
      .innerJoin(sessions, eq(sessions.id, pushTokens.sessionId))
      .where(and(isNull(sessions.revokedAt), which));
    return rows.map(({ previewKey, ...row }) => ({
      ...row,
      previewKey: previewKey && unseal(this.ctx.keys, PREVIEW_KEY, previewKey),
    }));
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
