import { LumenError, UsernameSchema, type SetUsernameRequest } from '@lumen/contracts';
import { eq } from 'drizzle-orm';
import type { IdentityContext } from './context';
import { isUniqueViolation } from './db';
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

/** Palabras que, en un nombre visible, hacen pasar a alguien por el equipo de LUMEN. */
const STAFF_WORDS = new Set([
  'admin',
  'administrador',
  'soporte',
  'support',
  'suport',
  'moderador',
  'staff',
  'oficial',
  'official',
]);

/** Reservado entero o por palabras: «soporte.oficial» y «equipo.lumen.es» también suplantan. */
const isReserved = (username: string) =>
  username.startsWith('lumen') ||
  username.endsWith('lumen') ||
  username
    .split(/[._]+/)
    .some((word) => word === 'lumen' || RESERVED.has(word) || STAFF_WORDS.has(word));

/** El nombre visible sin tildes, símbolos ni mayúsculas, palabra a palabra. */
const plainWords = (name: string) =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .map((word) => word.replace(/\p{M}/gu, ''))
    .filter(Boolean);

/** Un nombre visible no puede decir que es LUMEN ni su equipo: «Soporte LUMEN», «L U M E N ✔». */
export function assertDisplayName(name: string | null): void {
  if (name === null) return;
  const words = plainWords(name);
  // «L U M E N» letra a letra también cuenta; «Illumenia» no.
  const spelled = words.filter((word) => word.length === 1).join('');
  const reserved = (word: string) => word === 'lumen' || STAFF_WORDS.has(word);
  if (words.some(reserved) || spelled.includes('lumen'))
    throw new LumenError('VALIDATION_FAILED', undefined, [
      { path: 'displayName', message: 'Ese nombre está reservado.' },
    ]);
}

/** @usuario único para contactar sin compartir el teléfono (NUC-02). */
export class UsernameService {
  constructor(private readonly ctx: IdentityContext) {}

  /** Libre para esta cuenta: el que ya es suyo también le vale. */
  async isAvailable(raw: string, accountId?: string): Promise<boolean> {
    const parsed = UsernameSchema.safeParse(raw);
    if (!parsed.success || isReserved(parsed.data)) return false;
    const [taken] = await this.ctx.db
      .select({ id: accounts.id })
      .from(accounts)
      .where(eq(accounts.username, parsed.data));
    return !taken || taken.id === accountId;
  }

  async set(accountId: string, req: SetUsernameRequest): Promise<void> {
    assertDisplayName(req.displayName);
    if (!(await this.isAvailable(req.username, accountId))) throw new LumenError('USERNAME_TAKEN');
    try {
      await this.ctx.db
        .update(accounts)
        .set({ username: req.username, displayName: req.displayName })
        .where(eq(accounts.id, accountId));
    } catch (error) {
      // Dos altas a la vez con el mismo nombre: la restricción única decide.
      if (isUniqueViolation(error)) throw new LumenError('USERNAME_TAKEN');
      throw error;
    }
  }

  /** Nombre visible, editable desde el perfil social (SOC-01). */
  async setDisplayName(accountId: string, displayName: string | null): Promise<void> {
    assertDisplayName(displayName);
    await this.ctx.db.update(accounts).set({ displayName }).where(eq(accounts.id, accountId));
  }
}
