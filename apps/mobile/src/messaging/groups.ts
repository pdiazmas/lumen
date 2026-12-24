import type { GroupSettings, GroupState } from '@lumen/contracts';
import type { GroupRecord, MessageBody } from './store';

/** Por defecto todos escriben y añaden; solo los administradores cambian el nombre. */
export const DEFAULT_GROUP_SETTINGS: GroupSettings = {
  onlyAdminsSend: false,
  onlyAdminsAdd: false,
  onlyAdminsEdit: true,
};

export const memberIds = (g: GroupState) => g.members.map((m) => m.accountId);
export const isMember = (g: GroupState, accountId: string) => memberIds(g).includes(accountId);
export const isAdmin = (g: GroupState, accountId: string) =>
  g.members.some((m) => m.accountId === accountId && m.role === 'admin');

export const canSend = (g: GroupRecord, accountId: string) =>
  !g.left && isMember(g, accountId) && (!g.settings.onlyAdminsSend || isAdmin(g, accountId));
export const canAdd = (g: GroupRecord, accountId: string) =>
  !g.left && isMember(g, accountId) && (!g.settings.onlyAdminsAdd || isAdmin(g, accountId));
export const canRename = (g: GroupRecord, accountId: string) =>
  !g.left && isMember(g, accountId) && (!g.settings.onlyAdminsEdit || isAdmin(g, accountId));

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * ¿Puede `senderId` pasar el grupo de `current` a `next`? Lo comprueban todos los miembros al
 * recibir la actualización, así que nadie puede saltarse los permisos con un cliente modificado.
 * Un administrador puede cambiarlo todo; los demás solo añadir personas o renombrar si se permite.
 */
export function allowedChange(current: GroupState, next: GroupState, senderId: string): boolean {
  if (next.id !== current.id || next.revision <= current.revision) return false;
  if (!isMember(current, senderId) || !next.members.some((m) => m.role === 'admin')) return false;
  if (isAdmin(current, senderId)) return true;
  const kept = next.members.filter((m) => isMember(current, m.accountId));
  const added = next.members.filter((m) => !isMember(current, m.accountId));
  return (
    sameJson(next.settings, current.settings) &&
    sameJson(kept, current.members) &&
    (added.length === 0 ||
      (!current.settings.onlyAdminsAdd && added.every((m) => m.role === 'member'))) &&
    (next.name === current.name || !current.settings.onlyAdminsEdit)
  );
}

/**
 * Un grupo que este móvil no conocía: recién creado, o uno al que acaban de añadirnos (GRP-01).
 * Solo vale si estamos dentro y lo manda uno de sus administradores o, en un grupo ya en marcha
 * que deja añadir a cualquiera, uno de sus miembros.
 */
export const allowedCreation = (next: GroupState, senderId: string, me: string) =>
  isMember(next, me) &&
  (isAdmin(next, senderId) ||
    (next.revision > 0 && isMember(next, senderId) && !next.settings.onlyAdminsAdd));

/**
 * Las etiquetas que ya conocemos ganan a las del estado recibido: cada miembro cambia la suya con
 * su propio mensaje, que puede ser más reciente.
 */
export const mergeLabels = (current: GroupState | null, next: GroupState) => {
  const ids = new Set(memberIds(next));
  const known = Object.entries({ ...next.labels, ...(current?.labels ?? {}) });
  return Object.fromEntries(known.filter(([id]) => ids.has(id)));
};

/** Quita a quien sale. Si no queda ningún administrador, pasa a serlo el miembro más antiguo. */
export function withoutMember(g: GroupRecord, accountId: string): GroupRecord {
  const members = g.members.filter((m) => m.accountId !== accountId);
  const [first, ...rest] = members;
  const promoted =
    first && !members.some((m) => m.role === 'admin')
      ? [{ ...first, role: 'admin' as const }, ...rest]
      : members;
  const { [accountId]: _removed, ...labels } = g.labels;
  return { ...g, members: promoted, labels };
}

type SystemBody = Extract<MessageBody, { kind: 'system' }>;

/** Avisos que se muestran en el chat al cambiar el grupo. */
export function systemEvents(
  current: GroupState | null,
  next: GroupState,
  actorId: string,
): SystemBody[] {
  const event = (kind: SystemBody['event'], targetIds: string[] = []): SystemBody => ({
    kind: 'system',
    event: kind,
    actorId,
    targetIds,
  });
  if (!current) return [event('created')];
  const before = new Map(current.members.map((m) => [m.accountId, m.role]));
  const after = new Map(next.members.map((m) => [m.accountId, m.role]));
  const ids = (pick: (id: string) => boolean, from: Map<string, string>) =>
    [...from.keys()].filter(pick);
  const events = [
    event(
      'added',
      ids((id) => !before.has(id), after),
    ),
    event(
      'removed',
      ids((id) => !after.has(id), before),
    ),
    event(
      'promoted',
      ids((id) => before.get(id) === 'member' && after.get(id) === 'admin', after),
    ),
    event(
      'demoted',
      ids((id) => before.get(id) === 'admin' && after.get(id) === 'member', after),
    ),
  ].filter((e) => e.targetIds.length);
  return next.name === current.name ? events : [...events, event('renamed')];
}
