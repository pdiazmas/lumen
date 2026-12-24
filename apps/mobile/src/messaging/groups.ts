import type { GroupSettings, GroupState } from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import type { GroupRecord, MessageBody } from './store';

/**
 * Los grupos llevan UUID de versión 8 y las cuentas de versión 7: con el id de una persona no se
 * puede crear un grupo que ocupe su chat (SEC-02).
 */
export const newGroupId = (now?: number) => uuidv7(now).replace(/^(.{14})7/, '$18');
const isGroupId = (id: string) => id[14] === '8';

/** Un miembro que se ha perdido cambios se pone al día; uno que salta mucho más quiere bloquearlos. */
const MAX_REVISION_STEP = 1000;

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
  const step = next.revision - current.revision;
  if (next.id !== current.id || step <= 0 || step > MAX_REVISION_STEP) return false;
  if (!isMember(current, senderId) || !next.members.some((m) => m.role === 'admin')) return false;
  if (isAdmin(current, senderId)) return true;
  const kept = next.members.filter((m) => isMember(current, m.accountId));
  const added = next.members.filter((m) => !isMember(current, m.accountId));
  // Subir la revisión sin cambiar nada solo sirve para tapar los cambios de los demás.
  if (!added.length && next.name === current.name) return false;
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
  isGroupId(next.id) &&
  isMember(next, me) &&
  (isAdmin(next, senderId) ||
    (next.revision > 0 && isMember(next, senderId) && !next.settings.onlyAdminsAdd));

/**
 * En un grupo conocido solo cuentan las etiquetas que cada miembro se ha puesto con su propio
 * mensaje: las del estado recibido las escribe quien lo manda y podría inventarlas.
 */
export const mergeLabels = (current: GroupState | null, next: GroupState) => {
  const ids = new Set(memberIds(next));
  return Object.fromEntries(Object.entries((current ?? next).labels).filter(([id]) => ids.has(id)));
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
