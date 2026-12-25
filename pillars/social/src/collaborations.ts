import { LumenError } from '@lumen/contracts';
import { and, desc, eq, gt, notInArray, or } from 'drizzle-orm';
import type { SocialContext } from './context';
import type { FollowService } from './follows';
import { postsOf } from './queries';
import { postCollaborators, posts } from './schema';
import { PUBLISHED, type Visibility } from './visibility';

/** Coautores de una publicación (SOC-16): el autor invita y cada cuenta acepta o rechaza. */
export class CollaborationService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly visibility: Visibility,
    private readonly follows: FollowService,
  ) {}

  /** Fija la lista de coautores: quita a quien ya no está e invita a quien es nuevo. */
  async set(authorId: string, postId: string, accountIds: string[]): Promise<void> {
    await this.visibility.ownPost(authorId, postId);
    if (accountIds.includes(authorId)) throw new LumenError('VALIDATION_FAILED');
    const already = await this.ctx.db
      .select({ id: postCollaborators.accountId })
      .from(postCollaborators)
      .where(eq(postCollaborators.postId, postId));
    // Quien ya estaba no se comprueba: si ha apagado Social, no se podría cambiar nada más.
    const known = new Set(already.map(({ id }) => id));
    for (const id of accountIds) if (!known.has(id)) await this.follows.visible(authorId, id);
    const createdAt = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      await tx
        .delete(postCollaborators)
        .where(
          and(
            eq(postCollaborators.postId, postId),
            accountIds.length ? notInArray(postCollaborators.accountId, accountIds) : undefined,
          ),
        );
      if (!accountIds.length) return;
      await tx
        .insert(postCollaborators)
        .values(
          accountIds.map((accountId) => ({
            postId,
            accountId,
            status: 'invitada' as const,
            createdAt,
          })),
        )
        .onConflictDoNothing();
    });
  }

  /** Aceptar la invitación, o rechazarla (o dejar de ser coautor) con accept = false. */
  async answer(accountId: string, postId: string, accept: boolean): Promise<void> {
    await this.visibility.post(accountId, postId);
    const mine = and(
      eq(postCollaborators.postId, postId),
      eq(postCollaborators.accountId, accountId),
    );
    const [row] = await this.ctx.db.select().from(postCollaborators).where(mine);
    if (!row) throw new LumenError('NOT_FOUND');
    if (accept) {
      await this.ctx.db.update(postCollaborators).set({ status: 'aceptada' }).where(mine);
    } else {
      await this.ctx.db.delete(postCollaborators).where(mine);
    }
  }

  /** Invitaciones sin responder, para Actividad. */
  pending(
    accountId: string,
    since: Date,
  ): Promise<{ postId: string; actorId: string; at: Date }[]> {
    return this.ctx.db
      .select({ postId: posts.id, actorId: posts.authorId, at: postCollaborators.createdAt })
      .from(postCollaborators)
      .innerJoin(posts, eq(posts.id, postCollaborators.postId))
      .where(
        and(
          eq(postCollaborators.accountId, accountId),
          eq(postCollaborators.status, 'invitada'),
          PUBLISHED,
          gt(postCollaborators.createdAt, since),
        ),
      )
      .orderBy(desc(postCollaborators.createdAt));
  }

  /** Al bloquear: ninguna de las dos sigue como coautora de la otra. */
  async removeBetween(a: string, b: string): Promise<void> {
    const of = (author: string, collaborator: string) =>
      and(
        eq(postCollaborators.accountId, collaborator),
        postsOf(this.ctx.db, postCollaborators.postId, author),
      );
    await this.ctx.db.delete(postCollaborators).where(or(of(a, b), of(b, a)));
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(postCollaborators).where(eq(postCollaborators.accountId, accountId));
  }
}
