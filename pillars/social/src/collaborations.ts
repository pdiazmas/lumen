import { LumenError } from '@lumen/contracts';
import { and, desc, eq, gt, ne, notInArray, or } from 'drizzle-orm';
import type { SocialContext } from './context';
import type { FollowService } from './follows';
import { postsOf } from './queries';
import type { SafetyService } from './safety';
import { postCollaborators, posts } from './schema';
import { PUBLISHED, type Visibility } from './visibility';

/** Coautores de una publicación (SOC-16): el autor invita y cada cuenta acepta o rechaza. */
export class CollaborationService {
  constructor(
    private readonly ctx: SocialContext,
    private readonly visibility: Visibility,
    private readonly follows: FollowService,
    private readonly safety: SafetyService,
  ) {}

  /**
   * Fija la lista de coautores: quita a quien ya no está e invita a quien es nuevo, si deja que la
   * autora le etiquete (SOC-24). A quien ya rechazó no se le vuelve a invitar.
   */
  async set(authorId: string, postId: string, accountIds: string[]): Promise<void> {
    await this.visibility.ownPost(authorId, postId);
    if (accountIds.includes(authorId)) throw new LumenError('VALIDATION_FAILED');
    const already = await this.ctx.db
      .select({ id: postCollaborators.accountId })
      .from(postCollaborators)
      .where(eq(postCollaborators.postId, postId));
    // Quien ya estaba no se comprueba: si ha apagado Social, no se podría cambiar nada más.
    const known = new Set(already.map(({ id }) => id));
    for (const id of accountIds) {
      if (known.has(id)) continue;
      await this.follows.visible(authorId, id);
      if (!(await this.safety.allows(id, authorId, 'tags'))) throw new LumenError('FORBIDDEN');
    }
    const createdAt = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      await tx
        .delete(postCollaborators)
        .where(
          and(
            eq(postCollaborators.postId, postId),
            ne(postCollaborators.status, 'rechazada'),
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

  /**
   * Aceptar la invitación, o rechazarla (o dejar de ser coautor) con accept = false. Salir se puede
   * siempre, aunque la publicación ya no se vea.
   */
  async answer(accountId: string, postId: string, accept: boolean): Promise<void> {
    if (accept) await this.visibility.post(accountId, postId);
    const mine = and(
      eq(postCollaborators.postId, postId),
      eq(postCollaborators.accountId, accountId),
    );
    const updated = await this.ctx.db
      .update(postCollaborators)
      .set({ status: accept ? 'aceptada' : 'rechazada' })
      .where(mine)
      .returning({ id: postCollaborators.postId });
    if (!updated.length) throw new LumenError('NOT_FOUND');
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
