import { eq } from 'drizzle-orm';
import type { StaffContext } from './context';
import { outages } from './schema';

/** Lo que el servidor no consigue hacer (mandar correos o SMS), para saberlo también si se reinicia. */
export class OutageService {
  constructor(private readonly ctx: StaffContext) {}

  list(): Promise<(typeof outages.$inferSelect)[]> {
    return this.ctx.db.select().from(outages);
  }

  async open(name: string, since: Date): Promise<void> {
    await this.ctx.db.insert(outages).values({ name, since }).onConflictDoNothing();
  }

  async close(name: string): Promise<void> {
    await this.ctx.db.delete(outages).where(eq(outages.name, name));
  }
}
