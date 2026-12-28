import {
  INVITE_REWARD_CENTS,
  INVITE_REWARD_MAX,
  INVITE_WINDOW_DAYS,
  LumenError,
  type Invitations,
} from '@lumen/contracts';
import { asc, eq } from 'drizzle-orm';
import { findAccount } from './accounts';
import type { BlockService } from './blocks';
import { addSeconds, type IdentityContext } from './context';
import type { DirectoryService } from './directory';
import { perkUsed } from './perks';
import { accounts, invitations } from './schema';
import { formerOwner } from './usernames';

/**
 * Invitaciones (TRV-13). El código es el @usuario de quien invita. Cuenta cuando la persona invitada
 * se verifica; la recompensa llega a la cartera con el pilar Banco.
 */
export class InvitationService {
  constructor(
    private readonly ctx: IdentityContext,
    private readonly directory: DirectoryService,
    private readonly blocks: BlockService,
  ) {}

  /** La persona recién registrada indica quién la invitó, una sola vez y en sus primeros días. */
  async accept(inviteeId: string, code: string): Promise<void> {
    const invitee = await findAccount(this.ctx, inviteeId);
    const now = this.ctx.clock.now();
    const inviter = await this.inviter(code);
    const late = addSeconds(invitee.createdAt, INVITE_WINDOW_DAYS * 86_400) < now;
    // Quien invita ya estaba: si no, varias personas se invitarían en círculo por nadie nuevo.
    const wasHere =
      inviter && (await findAccount(this.ctx, inviter.accountId)).createdAt < invitee.createdAt;
    const valid =
      inviter &&
      wasHere &&
      !late &&
      !(await perkUsed(this.ctx, inviteeId, 'invitation')) &&
      !(await this.blocks.isBlockedBetween(inviteeId, inviter.accountId));
    if (!valid) throw this.refused();
    const inserted = await this.ctx.db
      .insert(invitations)
      .values({ inviteeId, inviterId: inviter.accountId, acceptedAt: now })
      .onConflictDoNothing()
      .returning();
    if (!inserted.length) throw new LumenError('CONFLICT');
  }

  private refused = () =>
    new LumenError('VALIDATION_FAILED', undefined, [
      { path: 'code', message: 'Esta invitación no vale para tu cuenta.' },
    ]);

  /** De quién es el código. Tras cambiar de @usuario, el enlace ya enviado vale mientras nadie más lo coja. */
  private async inviter(code: string) {
    const current = await this.directory.byUsername(code);
    if (current) return current;
    const former = await formerOwner(this.ctx, code.replace(/^@/, '').toLowerCase());
    return former ? (await this.directory.profiles([former]))[0] : undefined;
  }

  async mine(inviterId: string): Promise<Invitations> {
    const me = await findAccount(this.ctx, inviterId);
    const rows = await this.ctx.db
      .select({
        inviteeId: invitations.inviteeId,
        acceptedAt: invitations.acceptedAt,
        verification: accounts.verification,
      })
      .from(invitations)
      .innerJoin(accounts, eq(accounts.id, invitations.inviteeId))
      .where(eq(invitations.inviterId, inviterId))
      .orderBy(asc(invitations.acceptedAt));
    const profiles = new Map(
      (await this.directory.profiles(rows.map((r) => r.inviteeId))).map((p) => [p.accountId, p]),
    );
    const blocked = new Set(await this.blocks.blockedIds(inviterId));
    let rewarded = 0;
    const list = rows.flatMap((r) => {
      const profile = profiles.get(r.inviteeId);
      if (!profile || blocked.has(r.inviteeId)) return [];
      const verified = r.verification === 'approved';
      const rewardCents = verified && rewarded++ < INVITE_REWARD_MAX ? INVITE_REWARD_CENTS : 0;
      return [
        {
          profile,
          status: verified ? ('verificada' as const) : ('pendiente' as const),
          rewardCents,
          invitedAt: r.acceptedAt.toISOString(),
        },
      ];
    });
    return { code: me.username, rewardCents: INVITE_REWARD_CENTS, invitations: list.reverse() };
  }
}
