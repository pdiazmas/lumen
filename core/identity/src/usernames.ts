import { LumenError, UsernameSchema, type SetUsernameRequest } from '@lumen/contracts';
import { eq } from 'drizzle-orm';
import type { IdentityContext } from './context';
import { accounts } from './schema';

/** Nombres que podrían usarse para suplantar a LUMEN o a su equipo. */
const RESERVED = new Set([
  'lumen',
  'admin',
  'administrador',
  'soporte',
  'support',
  'ayuda',
  'help',
  'seguridad',
  'security',
  'oficial',
  'official',
  'moderador',
  'staff',
  'root',
  'system',
]);

const isReserved = (username: string) =>
  RESERVED.has(username) || username.startsWith('lumen') || username.endsWith('lumen');

/** @usuario único para contactar sin compartir el teléfono (NUC-02). */
export class UsernameService {
  constructor(private readonly ctx: IdentityContext) {}

  async isAvailable(raw: string): Promise<boolean> {
    const parsed = UsernameSchema.safeParse(raw);
    if (!parsed.success || isReserved(parsed.data)) return false;
    const [taken] = await this.ctx.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.username, parsed.data));
    return !taken;
  }

  async set(accountId: string, req: SetUsernameRequest): Promise<void> {
    if (!(await this.isAvailable(req.username))) throw new LumenError('USERNAME_TAKEN');
    try {
      await this.ctx.db
        .update(accounts)
        .set({ username: req.username, displayName: req.displayName })
        .where(eq(accounts.id, accountId));
    } catch {
      // Dos altas a la vez con el mismo nombre: la restricción única decide.
      throw new LumenError('USERNAME_TAKEN');
    }
  }

  /** Nombre visible, editable desde el perfil social (SOC-01). */
  async setDisplayName(accountId: string, displayName: string | null): Promise<void> {
    await this.ctx.db.update(accounts).set({ displayName }).where(eq(accounts.id, accountId));
  }
}
