import { LumenError, type WorkProfile, type WorkProfileInput } from '@lumen/contracts';
import { eq, inArray } from 'drizzle-orm';
import type { TrabajoContext, TrabajoDb } from './context';
import { profiles } from './schema';

/** Perfil profesional y señal de «disponible para trabajar» (TRA-01, TRA-03). */
export class ProfileService {
  constructor(private readonly ctx: TrabajoContext) {}

  async get(accountId: string, db: TrabajoDb = this.ctx.db): Promise<WorkProfile | null> {
    const [row] = await db.select().from(profiles).where(eq(profiles.accountId, accountId));
    return row?.data ?? null;
  }

  async byAccount(accountIds: string[]): Promise<Map<string, WorkProfile>> {
    if (!accountIds.length) return new Map();
    const rows = await this.ctx.db
      .select()
      .from(profiles)
      .where(inArray(profiles.accountId, accountIds));
    return new Map(rows.map((row) => [row.accountId, row.data]));
  }

  /**
   * Crea o cambia el perfil. Exige identidad verificada, que incluye la edad (NUC-06): sin perfil
   * no hay candidaturas ni empresas, así que esta es la puerta de todo el pilar.
   */
  async save(accountId: string, input: WorkProfileInput): Promise<WorkProfile> {
    if (!(await this.ctx.identity.isVerified(accountId))) throw new LumenError('FORBIDDEN');
    const data = { ...input, skills: [...new Set(input.skills)] };
    const updatedAt = this.ctx.clock.now();
    await this.ctx.db
      .insert(profiles)
      .values({ accountId, data, updatedAt })
      .onConflictDoUpdate({ target: profiles.accountId, set: { data, updatedAt } });
    return data;
  }

  async purge(accountId: string): Promise<void> {
    await this.ctx.db.delete(profiles).where(eq(profiles.accountId, accountId));
  }
}
