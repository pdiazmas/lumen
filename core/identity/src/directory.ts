import { LumenError, type PublicProfile } from '@lumen/contracts';
import { and, eq, inArray, like, notExists, or, sql } from 'drizzle-orm';
import type { IdentityContext } from './context';
import { accounts, blocks } from './schema';

const SEARCH_LIMIT = 20;

/** Búsqueda de personas por @usuario para escribirles. Sin congeladas ni bloqueos (NUC-19). */
export class DirectoryService {
  constructor(private readonly ctx: IdentityContext) {}

  async search(viewerId: string, query: string): Promise<PublicProfile[]> {
    const prefix = query.replace(/^@/, '').replace(/[\\%_]/g, (c) => `\\${c}`);
    const rows = await this.ctx.db
      .select()
      .from(accounts)
      .where(
        and(
          like(accounts.username, `${prefix}%`),
          eq(accounts.status, 'active'),
          sql`${accounts.id} <> ${viewerId}`,
          notExists(
            this.ctx.db
              .select({ one: sql`1` })
              .from(blocks)
              .where(
                or(
                  and(eq(blocks.blockerId, viewerId), eq(blocks.blockedId, accounts.id)),
                  and(eq(blocks.blockerId, accounts.id), eq(blocks.blockedId, viewerId)),
                ),
              ),
          ),
        ),
      )
      .orderBy(accounts.username)
      .limit(SEARCH_LIMIT);
    return rows.map(toProfile);
  }

  /** Perfiles públicos por id; los que no existen o están congelados no se devuelven. */
  async profiles(ids: string[]): Promise<PublicProfile[]> {
    if (!ids.length) return [];
    const rows = await this.ctx.db
      .select()
      .from(accounts)
      .where(and(inArray(accounts.id, ids), eq(accounts.status, 'active')));
    return rows.filter((r) => r.username).map(toProfile);
  }

  async isActive(accountId: string): Promise<boolean> {
    const [row] = await this.ctx.db
      .select({ status: accounts.status })
      .from(accounts)
      .where(eq(accounts.id, accountId));
    return row?.status === 'active';
  }

  async profile(accountId: string): Promise<PublicProfile> {
    const [profile] = await this.profiles([accountId]);
    if (!profile) throw new LumenError('NOT_FOUND');
    return profile;
  }

  /** Cuenta activa por @usuario (perfil social, SOC-01). */
  async byUsername(username: string): Promise<PublicProfile | null> {
    const [row] = await this.ctx.db
      .select()
      .from(accounts)
      .where(and(eq(accounts.username, username), eq(accounts.status, 'active')));
    return row ? toProfile(row) : null;
  }
}

function toProfile(row: typeof accounts.$inferSelect): PublicProfile {
  return {
    accountId: row.id,
    username: row.username ?? '',
    displayName: row.displayName,
    verified: row.verification === 'approved',
  };
}
