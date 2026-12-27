import {
  COVER_LETTERS_MAX,
  LumenError,
  type CoverLetter,
  type CoverLetterInput,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import { and, asc, eq } from 'drizzle-orm';
import { exclusively, type TrabajoContext } from './context';
import { coverLetters } from './schema';

/**
 * Cartas de presentación guardadas (TRA-02). Son un borrador de quien las escribe: la empresa solo
 * ve el texto que se envía con cada candidatura, nunca esta lista.
 */
export class CoverLetterService {
  constructor(private readonly ctx: TrabajoContext) {}

  async list(ownerId: string): Promise<CoverLetter[]> {
    const rows = await this.ctx.db
      .select()
      .from(coverLetters)
      .where(eq(coverLetters.ownerId, ownerId))
      .orderBy(asc(coverLetters.id));
    return rows.map(({ id, title, text }) => ({ id, title, text }));
  }

  async add(ownerId: string, input: CoverLetterInput): Promise<CoverLetter> {
    const createdAt = this.ctx.clock.now();
    const id = uuidv7(createdAt.getTime());
    return exclusively(this.ctx, `letters:${ownerId}`, async (tx) => {
      const saved = await tx.select().from(coverLetters).where(eq(coverLetters.ownerId, ownerId));
      // La misma carta enviada otra vez es un reintento: dos iguales no sirven de nada.
      const twin = saved.find(({ title, text }) => title === input.title && text === input.text);
      if (twin) return { id: twin.id, ...input };
      if (saved.length >= COVER_LETTERS_MAX) throw new LumenError('LIMIT_REACHED');
      await tx.insert(coverLetters).values({ id, ownerId, ...input, createdAt });
      return { id, ...input };
    });
  }

  /** Borra una carta propia; la de otra persona, para quien pide, no existe. */
  async remove(ownerId: string, id: string): Promise<void> {
    const removed = await this.ctx.db
      .delete(coverLetters)
      .where(and(eq(coverLetters.id, id), eq(coverLetters.ownerId, ownerId)))
      .returning({ id: coverLetters.id });
    if (!removed.length) throw new LumenError('NOT_FOUND');
  }

  async purge(ownerId: string): Promise<void> {
    await this.ctx.db.delete(coverLetters).where(eq(coverLetters.ownerId, ownerId));
  }
}
