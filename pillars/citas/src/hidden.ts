import { LumenError, type DatingHidden } from '@lumen/contracts';
import { and, count, eq, or } from 'drizzle-orm';
import type { CitasContext } from './context';
import { hidden } from './schema';

type Source = (typeof hidden.$inferSelect)['source'];

/**
 * Ocultarse de contactos y de personas concretas (CIT-36). Los teléfonos de la agenda solo se usan
 * para encontrar sus cuentas en la identidad y no se guardan: se guarda a quién te ocultas.
 */
export class HiddenService {
  constructor(private readonly ctx: CitasContext) {}

  async list(ownerId: string): Promise<DatingHidden> {
    const rows = await this.ctx.db.select().from(hidden).where(eq(hidden.ownerId, ownerId));
    const people = rows.filter((r) => r.source === 'persona').map((r) => r.hiddenId);
    return {
      contacts: rows.filter((r) => r.source === 'contacto').length,
      people: await this.ctx.identity.profiles(people),
    };
  }

  /** Sustituye los contactos ocultos por las cuentas de estos teléfonos. */
  async hideContacts(ownerId: string, phones: string[]): Promise<DatingHidden> {
    const found = await this.ctx.identity.accountsByPhones([...new Set(phones)]);
    const ids = found.filter((id) => id !== ownerId);
    const createdAt = this.ctx.clock.now();
    await this.ctx.db.transaction(async (tx) => {
      await tx.delete(hidden).where(this.of(ownerId, 'contacto'));
      if (ids.length) {
        await tx
          .insert(hidden)
          .values(
            ids.map((hiddenId) => ({ ownerId, hiddenId, source: 'contacto' as const, createdAt })),
          )
          // Dos envíos de la agenda a la vez guardan lo mismo.
          .onConflictDoNothing();
      }
    });
    return this.list(ownerId);
  }

  async showContacts(ownerId: string): Promise<void> {
    await this.ctx.db.delete(hidden).where(this.of(ownerId, 'contacto'));
  }

  async hidePerson(ownerId: string, hiddenId: string): Promise<void> {
    if (ownerId === hiddenId) throw new LumenError('VALIDATION_FAILED');
    if (!(await this.ctx.identity.profiles([hiddenId])).length) throw new LumenError('NOT_FOUND');
    await this.ctx.db
      .insert(hidden)
      .values({ ownerId, hiddenId, source: 'persona', createdAt: this.ctx.clock.now() })
      .onConflictDoNothing();
  }

  async showPerson(ownerId: string, hiddenId: string): Promise<void> {
    await this.ctx.db
      .delete(hidden)
      .where(and(this.of(ownerId, 'persona'), eq(hidden.hiddenId, hiddenId)));
  }

  /** Con quién no se cruza en Descubrir: a quien se oculta y quien se oculta de ella. */
  async apart(accountId: string): Promise<Set<string>> {
    const rows = await this.ctx.db
      .select({ ownerId: hidden.ownerId, hiddenId: hidden.hiddenId })
      .from(hidden)
      .where(or(eq(hidden.ownerId, accountId), eq(hidden.hiddenId, accountId)));
    return new Set(rows.map((r) => (r.ownerId === accountId ? r.hiddenId : r.ownerId)));
  }

  async isApart(a: string, b: string): Promise<boolean> {
    const [row] = await this.ctx.db
      .select({ n: count() })
      .from(hidden)
      .where(
        or(
          and(eq(hidden.ownerId, a), eq(hidden.hiddenId, b)),
          and(eq(hidden.ownerId, b), eq(hidden.hiddenId, a)),
        ),
      );
    return (row?.n ?? 0) > 0;
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db
      .delete(hidden)
      .where(or(eq(hidden.ownerId, accountId), eq(hidden.hiddenId, accountId)));
  }

  private of(ownerId: string, source: Source) {
    return and(eq(hidden.ownerId, ownerId), eq(hidden.source, source));
  }
}
