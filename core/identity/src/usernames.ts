import { LumenError, UsernameSchema, type SetUsernameRequest } from '@lumen/contracts';
import { and, eq, gt } from 'drizzle-orm';
import { tellContacts, accountContacts } from './accounts';
import { CONTACT_UNDO_DAYS, recentlyRemoved } from './contact-history';
import { addSeconds, type IdentityContext } from './context';
import { isUniqueViolation, lockAccount } from './db';
import { accounts, previousUsernames } from './schema';
import { assertOpen } from './sessions';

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
export function assertDisplayName(name?: string | null): void {
  if (!name) return;
  const words = plainWords(name);
  // «L U M E N» letra a letra también cuenta; «Illumenia» no.
  const spelled = words.filter((word) => word.length === 1).join('');
  const reserved = (word: string) => word === 'lumen' || STAFF_WORDS.has(word);
  if (words.some(reserved) || spelled.includes('lumen'))
    throw new LumenError('VALIDATION_FAILED', undefined, [
      { path: 'displayName', message: 'Ese nombre está reservado.' },
    ]);
}

/** De quién era hasta hace poco un @usuario: durante ese tiempo sigue sirviendo para recuperarla. */
export async function formerOwner(
  ctx: IdentityContext,
  username: string,
): Promise<string | undefined> {
  const since = addSeconds(ctx.clock.now(), -CONTACT_UNDO_DAYS * 24 * 3600);
  const [row] = await ctx.db
    .select({ accountId: previousUsernames.accountId })
    .from(previousUsernames)
    .where(and(eq(previousUsernames.username, username), gt(previousUsernames.changedAt, since)));
  return row?.accountId;
}

/** Cambios de @usuario que caben en el tiempo que se guarda el anterior. */
export const RENAMES_MAX = 5;

/** Cada cambio reserva el nombre anterior y avisa a cada contacto: se cuentan, aunque repita. */
function countRename(
  { renames, renamesSince }: Pick<typeof accounts.$inferSelect, 'renames' | 'renamesSince'>,
  now: Date,
) {
  const until = renamesSince && addSeconds(renamesSince, CONTACT_UNDO_DAYS * 24 * 3600);
  if (!until || until <= now) return { renames: 1, renamesSince: now };
  if (renames >= RENAMES_MAX)
    throw new LumenError(
      'RATE_LIMITED',
      undefined,
      undefined,
      Math.ceil((until.getTime() - now.getTime()) / 1000),
    );
  return { renames: renames + 1, renamesSince };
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
    const owner = taken?.id ?? (await formerOwner(this.ctx, parsed.data));
    return !owner || owner === accountId;
  }

  /** `sessionId`: la sesión que lo pide, que tiene que seguir abierta al guardarlo. */
  async set(accountId: string, req: SetUsernameRequest, sessionId?: string): Promise<void> {
    assertDisplayName(req.displayName);
    if (!(await this.isAvailable(req.username, accountId))) throw new LumenError('USERNAME_TAKEN');
    const changedAt = this.ctx.clock.now();
    let previous: string | null;
    try {
      previous = await this.ctx.db.transaction(async (tx) => {
        const { username, ...account } = await lockAccount(tx, accountId);
        if (sessionId) await assertOpen(tx, sessionId);
        const changes = username !== null && username !== req.username;
        await tx
          .update(accounts)
          .set({
            username: req.username,
            displayName: req.displayName,
            ...(changes ? countRename(account, changedAt) : {}),
          })
          .where(eq(accounts.id, accountId));
        if (!changes) return null;
        await tx
          .insert(previousUsernames)
          .values({ username, accountId, changedAt })
          .onConflictDoUpdate({
            target: previousUsernames.username,
            set: { accountId, changedAt },
          });
        return username;
      });
    } catch (error) {
      // Dos altas a la vez con el mismo nombre: la restricción única decide.
      if (isUniqueViolation(error)) throw new LumenError('USERNAME_TAKEN');
      throw error;
    }
    if (previous) await this.tellRename(accountId, previous);
  }

  /** El cambio ya está hecho: que falle el aviso no lo deshace. */
  private async tellRename(accountId: string, previous: string): Promise<void> {
    const own = await accountContacts(this.ctx, accountId);
    const removed = await recentlyRemoved(this.ctx, accountId, this.ctx.clock.now());
    await tellContacts(this.ctx, [...own, ...removed], 'username_changed', {
      username: previous,
    }).catch(() => undefined);
  }

  /** Nombre visible, editable desde el perfil social (SOC-01). */
  async setDisplayName(accountId: string, displayName: string | null): Promise<void> {
    assertDisplayName(displayName);
    await this.ctx.db.update(accounts).set({ displayName }).where(eq(accounts.id, accountId));
  }
}
