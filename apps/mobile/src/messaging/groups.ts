import {
  MAX_ABSENT_STAMPS,
  MAX_GROUP_MEMBERS,
  MAX_GROUP_REVISION,
  type GroupChange,
  type GroupRole,
  type GroupStamp,
  type GroupSettings,
  type GroupState,
  type ModeKey,
} from '@lumen/contracts';
import { uuidv7 } from '@lumen/crypto';
import type { GroupRecord, MessageBody } from './store';

/** Dos administradores que se quitan «a la vez»: lo que tarda en llegar un mensaje con red. */
export const SAME_TIME_MS = 60_000;

/**
 * Los grupos llevan UUID de versión 8 y las cuentas de versión 7: con el id de una persona no se
 * puede crear un grupo que ocupe su chat (SEC-02).
 */
export const newGroupId = (now?: number) => uuidv7(now).replace(/^(.{14})7/, '$18');
const isGroupId = (id: string) => id[14] === '8';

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

const roleOf = (members: GroupState['members'], accountId: string) =>
  members.find((m) => m.accountId === accountId)?.role ?? null;

/** Lo que hay que hacer para pasar de un estado del grupo a otro. */
export const changeBetween = (before: GroupState, after: GroupState): GroupChange => ({
  set: after.members.filter((m) => roleOf(before.members, m.accountId) !== m.role),
  out: memberIds(before).filter((id) => !isMember(after, id)),
  ...(after.name === before.name ? {} : { name: after.name }),
  ...(JSON.stringify(after.settings) === JSON.stringify(before.settings)
    ? {}
    : { settings: after.settings }),
});

/** Un cambio con su autor y su hora. `now`: ha llegado recién hecho. */
export interface SignedChange {
  change: GroupChange;
  by: string;
  at: string;
  id: string;
  now?: boolean;
}

/** Desde cuándo manda, o mandaba, esa cuenta; vacío si es de quienes crearon el grupo. */
function seniority(stamp?: GroupStamp): string {
  if (!stamp) return '';
  return stamp.was === 'admin' ? (stamp.since ?? '') : stamp.at;
}

/** Entre dos que mandan, quien lleva más tiempo. La hora que diga cada uno no cuenta (R4A-02). */
function outranks(g: GroupRecord, a: string, b: string): boolean {
  const [sinceA, sinceB] = [seniority(g.stamps?.[a]), seniority(g.stamps?.[b])];
  return sinceA === sinceB ? a < b : sinceA < sinceB;
}

/**
 * Lo que era quien firma cuando hizo el cambio. Si dos administradores se quitan a la vez, queda quien
 * lleva más tiempo mandando, en cualquier orden que lleguen (GRP2-04). Solo vale para lo recién hecho:
 * a quien se expulsó no le sirve inventarse una hora anterior.
 */
function roleThen(g: GroupRecord, { by, at, now, change }: SignedChange) {
  const role = roleOf(g.members, by);
  const last = g.stamps?.[by];
  if (role === 'admin' || !now || last?.was !== 'admin') return role;
  const back = change.out.includes(last.by) || change.set.some((m) => m.accountId === last.by);
  // Se cruzan si son casi a la vez: quien quitó a otra persona hace días no se la encuentra de vuelta.
  if (last.by !== by && back) {
    const crossed = Date.parse(at) - Date.parse(last.at) < SAME_TIME_MS;
    return crossed && outranks(g, by, last.by) ? 'admin' : role;
  }
  return at < last.at ? 'admin' : role;
}

/**
 * ¿Puede hacerlo? Lo comprueban todos los miembros al recibirlo, así que nadie se salta los permisos
 * con un cliente modificado. Un administrador puede todo; los demás, añadir personas o cambiar el
 * nombre si el grupo lo permite.
 */
export function permits(g: GroupRecord, signed: SignedChange): boolean {
  const { change } = signed;
  const role = roleThen(g, signed);
  if (role !== 'member') return role === 'admin';
  const adds = change.set.every(
    (m) => m.role === 'member' && roleOf(g.members, m.accountId) !== 'admin',
  );
  return (
    !change.out.length &&
    !change.settings &&
    adds &&
    (!change.set.length || !g.settings.onlyAdminsAdd) &&
    (change.name === undefined || !g.settings.onlyAdminsEdit)
  );
}

/** Sin administradores, pasa a serlo la cuenta más antigua: en todos los móviles es la misma. */
function withAdmin(members: GroupState['members']): GroupState['members'] {
  if (!members.length || members.some((m) => m.role === 'admin')) return members;
  const oldest = members.map((m) => m.accountId).sort()[0];
  return members.map((m) => (m.accountId === oldest ? { ...m, role: 'admin' } : m));
}

/**
 * Suma un cambio al grupo. De cada parte queda lo último que se hizo, así que da igual en qué orden
 * lleguen a cada móvil: todos acaban con el mismo grupo.
 */
export function withChange(g: GroupRecord, { change, by, at, id }: SignedChange): GroupRecord {
  const stamps = { ...g.stamps };
  let { members } = g;
  const leads = roleOf(members, by) === 'admin';
  const newer = (key: string) => {
    const last = stamps[key];
    return !last || at > last.at || (at === last.at && id > last.id);
  };
  const put = (accountId: string, role: GroupRole | null, stamp?: GroupStamp) => {
    const known = isMember({ ...g, members }, accountId);
    // De quien no cabe tampoco queda nada apuntado (R4A-04).
    if (role !== null && !known && members.length >= MAX_GROUP_MEMBERS) return;
    if (stamp) stamps[accountId] = stamp;
    else delete stamps[accountId];
    if (role === null) members = members.filter((m) => m.accountId !== accountId);
    else if (known)
      members = members.map((m) => (m.accountId === accountId ? { accountId, role } : m));
    else members = [...members, { accountId, role }];
  };
  const wanted = [
    ...change.out.map((accountId) => ({ accountId, role: null })),
    ...change.set.map(({ accountId, role }) => ({ accountId, role })),
  ];
  for (const { accountId, role } of wanted) {
    if (!newer(accountId)) continue;
    const was = roleOf(members, accountId);
    const since = was === 'admin' ? seniority(stamps[accountId]) : '';
    const stamp = { at, id, by, was, ...(since ? { since } : {}) };
    // Aunque ya esté así se apunta: si no, algo más antiguo que llegue después lo desharía (R3A-04).
    // Solo de quien manda y sobre otra persona: renovándose a sí mismo nadie sería expulsable (R4A-01).
    if (was === role) {
      if (leads && accountId !== by) stamps[accountId] = stamp;
      continue;
    }
    // Quien pierde el mando había quitado a quien se lo quita, que manda desde antes: eso ya no vale.
    const mine = stamps[by];
    const undone = was === 'admin' && !leads && mine?.by === accountId && mine.was === 'admin';
    const back = undone && outranks({ ...g, stamps }, by, accountId);
    put(accountId, role, stamp);
    // Vuelve con la antigüedad que tenía.
    if (back)
      put(by, 'admin', mine?.since ? { ...mine, at: mine.since, was: 'member' } : undefined);
  }
  let { name, settings } = g;
  if (change.name !== undefined && newer('name')) {
    name = change.name;
    stamps.name = { at, id, by };
  }
  if (change.settings && newer('settings')) {
    settings = change.settings;
    stamps.settings = { at, id, by };
  }
  members = withAdmin(members);
  return {
    ...g,
    name,
    settings,
    members,
    stamps: withoutOldest(stamps, members),
    labels: labelsOf(g.labels, members),
    revision: Math.min(g.revision + 1, MAX_GROUP_REVISION),
  };
}

type Stamps = NonNullable<GroupRecord['stamps']>;

/** De quien ya no está solo se guarda lo más nuevo. */
function withoutOldest(stamps: Stamps, members: GroupState['members']): Stamps {
  const inside = new Set(['name', 'settings', ...members.map((m) => m.accountId)]);
  const absent = Object.keys(stamps)
    .filter((key) => !inside.has(key))
    .sort((a, b) => stamps[b]!.at.localeCompare(stamps[a]!.at));
  if (absent.length <= MAX_ABSENT_STAMPS) return stamps;
  const dropped = new Set(absent.slice(MAX_ABSENT_STAMPS));
  return Object.fromEntries(Object.entries(stamps).filter(([key]) => !dropped.has(key)));
}

/** La hora de un cambio hecho aquí: siempre después de lo que se está cambiando (R4A-01). */
export function timeAfter(g: GroupRecord, change: GroupChange, now: string): string {
  const keys = [
    ...change.out,
    ...change.set.map((m) => m.accountId),
    ...(change.name === undefined ? [] : ['name']),
    ...(change.settings ? ['settings'] : []),
  ];
  const last = Math.max(0, ...keys.map((key) => Date.parse(g.stamps?.[key]?.at ?? '') || 0));
  return last < Date.parse(now) ? now : new Date(last + 1).toISOString();
}

/** Los cambios que han dejado un grupo como está, del más antiguo al más nuevo. */
export function changesIn(state: GroupState, stamps: Stamps = {}): SignedChange[] {
  const changes = new Map<string, SignedChange>();
  for (const [key, { at, id, by }] of Object.entries(stamps)) {
    const signed = changes.get(id) ?? { change: { set: [], out: [] }, by, at, id };
    const { change } = signed;
    const role = roleOf(state.members, key);
    if (key === 'name') change.name = state.name;
    else if (key === 'settings') change.settings = state.settings;
    else if (role) change.set.push({ accountId: key, role });
    else change.out.push(key);
    changes.set(id, signed);
  }
  return [...changes.values()].sort((a, b) => a.at.localeCompare(b.at) || (a.id < b.id ? -1 : 1));
}

const labelsOf = (labels: GroupState['labels'], members: GroupState['members']) =>
  Object.fromEntries(
    Object.entries(labels).filter(([id]) => members.some((m) => m.accountId === id)),
  );

/**
 * Un grupo que este móvil no conocía: recién creado, o uno al que acaban de añadirnos (GRP-01).
 * Solo vale si estamos dentro y lo manda uno de sus administradores o, en un grupo ya en marcha
 * que deja añadir a cualquiera, uno de sus miembros. Si lo hemos pedido (`asked`), basta con eso.
 */
export const allowedCreation = (next: GroupState, senderId: string, me: string, asked = false) =>
  isGroupId(next.id) &&
  isMember(next, me) &&
  (isAdmin(next, senderId) ||
    (isMember(next, senderId) && (asked || (next.revision > 0 && !next.settings.onlyAdminsAdd))));

/**
 * Un grupo recién conocido, como se guarda. Las etiquetas las pone cada uno en la suya: del estado
 * recibido solo vale la de quien lo manda, que las demás podría inventarlas (SEC2-17).
 */
export const joined = (
  group: GroupState,
  senderId: string,
  mode: ModeKey,
  stamps?: Stamps,
): GroupRecord => ({
  ...group,
  ...(stamps ? { stamps } : {}),
  mode,
  left: false,
  labels: labelsOf(
    group.labels,
    group.members.filter((m) => m.accountId === senderId),
  ),
});

/** Quita a quien sale por su cuenta. */
export function withoutMember(
  g: GroupRecord,
  accountId: string,
  stamp: Pick<GroupStamp, 'at' | 'id'>,
): GroupRecord {
  return withChange(g, { ...stamp, by: accountId, change: { set: [], out: [accountId] } });
}

type SystemBody = Extract<MessageBody, { kind: 'system' }>;

/** Avisos que se muestran en el chat al cambiar el grupo. */
export function systemEvents(
  current: GroupState | null,
  next: GroupState,
  actorId: string,
  me: string,
): SystemBody[] {
  const event = (kind: SystemBody['event'], targetIds: string[] = []): SystemBody => ({
    kind: 'system',
    event: kind,
    actorId,
    targetIds,
  });
  // A un grupo en marcha se entra; no lo ha creado quien te añade (GRP2-13).
  if (!current) return [next.revision ? event('added', [me]) : event('created')];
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
