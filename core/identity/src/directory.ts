import { LumenError, type PublicProfile } from '@lumen/contracts';
import {
  and,
  desc,
  eq,
  inArray,
  isNotNull,
  like,
  ne,
  not,
  notExists,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { containsWords, escapeLike } from '@lumen/search';
import type { IdentityContext } from './context';
import { contactDigest } from './otp';
import { accounts, blocks, contacts, removedContacts } from './schema';

const SEARCH_LIMIT = 20;
/** Cuentas que los demás pueden ver: activas y sin medida de moderación. */
/**
 * Con una medida de moderación. Quien resulta ser menor queda limitado en el acto, como una cuenta
 * restringida, sin esperar a que una persona decida si se cierra (NUC-06); si era un error, al
 * corregirlo deja de estarlo solo.
 */
export const limited = or(ne(accounts.moderation, 'none'), eq(accounts.verification, 'underage'))!;
const visible = and(eq(accounts.status, 'active'), not(limited))!;

/** Búsqueda de personas por @usuario o por nombre para escribirles. Sin congeladas, moderadas ni bloqueos (NUC-19). */
export class DirectoryService {
  constructor(private readonly ctx: IdentityContext) {}

  async search(viewerId: string, query: string): Promise<PublicProfile[]> {
    const byHandle = query.startsWith('@');
    const term = query.replace(/^@/, '');
    const handle = like(accounts.username, `${escapeLike(term.toLowerCase())}%`);
    const rows = await this.ctx.db
      .select()
      .from(accounts)
      .where(
        and(
          isNotNull(accounts.username),
          byHandle ? handle : or(handle, containsWords(accounts.displayName, term)),
          visible,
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
      // Primero quien se llama justo así, y luego los @usuario que empiezan igual: con muchos
      // homónimos, a quien se busca no lo deja fuera el orden alfabético.
      .orderBy(desc(eq(accounts.username, term.toLowerCase())), desc(handle), accounts.username)
      .limit(SEARCH_LIMIT);
    return rows.map(toProfile);
  }

  /**
   * Perfiles públicos por id; los que no existen o están congelados no se devuelven. El de quien mira
   * sale siempre: una medida lo esconde a los demás, no a sí misma (MED-05).
   */
  async profiles(ids: string[], viewerId?: string): Promise<PublicProfile[]> {
    if (!ids.length) return [];
    const rows = await this.ctx.db
      .select()
      .from(accounts)
      .where(
        and(inArray(accounts.id, ids), viewerId ? or(eq(accounts.id, viewerId), visible) : visible),
      );
    return rows.filter((r) => r.username).map(toProfile);
  }

  /** Perfiles públicos por id en cualquier estado, para quien ya las conoce y necesita nombrarlas. */
  async anyProfiles(ids: string[]): Promise<PublicProfile[]> {
    if (!ids.length) return [];
    const rows = await this.ctx.db.select().from(accounts).where(inArray(accounts.id, ids));
    return rows.filter((r) => r.username).map(toProfile);
  }

  /** Cuentas activas con alguno de estos teléfonos. Se buscan por su huella con clave (SEC-15). */
  async byPhones(phones: string[]): Promise<string[]> {
    if (!phones.length) return [];
    const digests = phones.map((destination) =>
      contactDigest(this.ctx, { channel: 'phone', destination }),
    );
    const rows = await this.ctx.db
      .selectDistinct({ id: contacts.accountId })
      .from(contacts)
      .innerJoin(accounts, eq(accounts.id, contacts.accountId))
      .where(and(inArray(contacts.digest, digests), visible));
    return rows.map((r) => r.id);
  }

  /**
   * Huellas de los contactos de cada cuenta, también los quitados hace poco: las mismas si se borra y
   * vuelve con ellos.
   */
  async contactDigests(accountIds: string[]): Promise<Map<string, string[]>> {
    const found = new Map<string, string[]>();
    if (!accountIds.length) return found;
    const { db } = this.ctx;
    const [now, before] = await Promise.all(
      [contacts, removedContacts].map((table) =>
        db
          .select({ accountId: table.accountId, digest: table.digest })
          .from(table)
          .where(inArray(table.accountId, accountIds)),
      ),
    );
    for (const { accountId, digest } of [...now!, ...before!])
      found.set(accountId, [...new Set([...(found.get(accountId) ?? []), digest])]);
    return found;
  }

  /** Qué cuenta tiene ahora cada una de estas huellas. */
  async accountsByDigests(digests: string[]): Promise<Map<string, string>> {
    if (!digests.length) return new Map();
    const rows = await this.ctx.db
      .select({ digest: contacts.digest, accountId: contacts.accountId })
      .from(contacts)
      .where(inArray(contacts.digest, digests));
    return new Map(rows.map(({ digest, accountId }) => [digest, accountId]));
  }

  /** Cuentas que los demás no ven: congeladas, en baja o con una medida de moderación. */
  async hiddenIds(): Promise<string[]> {
    const rows = await this.ctx.db.select({ id: accounts.id }).from(accounts).where(not(visible));
    return rows.map((row) => row.id);
  }

  private async among(ids: string[], condition: SQL | undefined): Promise<Set<string>> {
    if (!ids.length) return new Set();
    const rows = await this.ctx.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(and(inArray(accounts.id, ids), condition));
    return new Set(rows.map((row) => row.id));
  }

  /** De estas cuentas, las activas y sin medida de moderación. */
  activeAmong(ids: string[]): Promise<Set<string>> {
    return this.among(ids, visible);
  }

  /** De estas cuentas, las que tienen una medida de moderación. */
  restrictedAmong(ids: string[]): Promise<Set<string>> {
    return this.among(ids, limited);
  }

  /** De estas cuentas, las que ha cerrado la moderación. */
  closedAmong(ids: string[]): Promise<Set<string>> {
    return this.among(ids, eq(accounts.moderation, 'cerrada'));
  }

  /** De estas cuentas, las cerradas por estafa cuyo dinero no ha aprobado soporte. */
  fundsHeldAmong(ids: string[]): Promise<Set<string>> {
    return this.among(ids, eq(accounts.funds, 'retenido'));
  }

  /** Si la cuenta existe y no está cerrada: una restringida se puede denunciar y cobra lo suyo. */
  async isOpen(accountId: string): Promise<boolean> {
    const [row] = await this.ctx.db
      .select({ moderation: accounts.moderation })
      .from(accounts)
      .where(eq(accounts.id, accountId));
    return !!row && row.moderation !== 'cerrada';
  }

  async isActive(accountId: string): Promise<boolean> {
    return (await this.activeAmong([accountId])).has(accountId);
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
      .where(and(eq(accounts.username, username), visible));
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
