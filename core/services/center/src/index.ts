import type {
  CenterSource,
  CenterViewer,
  Home,
  HomeItem,
  Notice,
  Notices,
  NoticeTopic,
  NotificationTopic,
} from '@lumen/contracts';

const NOTICES_MAX = 100;

/** Cuándo abrió cada persona el centro de avisos por última vez. */
export interface SeenStore {
  seenAt(accountId: string): Promise<Date | null>;
  markSeen(accountId: string, at: Date): Promise<void>;
}

/** Qué pilares quiere ver cada persona (NUC-16). */
export type TopicPrefs = (accountId: string) => Promise<Record<NotificationTopic, boolean>>;

export interface CenterOptions {
  sources: CenterSource[];
  seen: SeenStore;
  topics: TopicPrefs;
  clock: { now(): Date };
}

/** Los avisos de seguridad llegan siempre; los de cada pilar, si la persona no los ha apagado. */
const enabled = (topic: NoticeTopic, prefs: Record<NotificationTopic, boolean>) =>
  topic === 'seguridad' || prefs[topic];

const newestFirst = <T extends { at: string }>(items: T[]) =>
  items.sort((a, b) => b.at.localeCompare(a.at));

/**
 * Junta lo que aporta cada fuente sin guardar nada de los pilares (D-93). Si una fuente falla, el
 * resto se sigue enseñando: un pilar caído no deja a nadie sin avisos de seguridad.
 */
async function collect<T>(
  sources: CenterSource[],
  read: (source: CenterSource) => Promise<T[]> | undefined,
): Promise<T[]> {
  const results = await Promise.allSettled(sources.flatMap((s) => read(s) ?? []));
  return results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
}

export function createCenter({ sources, seen, topics, clock }: CenterOptions) {
  const active = async (accountId: string) => {
    const prefs = await topics(accountId);
    return sources.filter((s) => enabled(s.topic, prefs));
  };

  async function notices(viewer: CenterViewer): Promise<Notices> {
    const [list, seenAt] = await Promise.all([
      active(viewer.accountId).then((from) => collect(from, (s) => s.notices?.(viewer))),
      seen.seenAt(viewer.accountId),
    ]);
    const shown: Notice[] = newestFirst(list).slice(0, NOTICES_MAX);
    const since = seenAt?.toISOString() ?? '';
    return { notices: shown, unread: shown.filter((n) => n.at > since).length };
  }

  return {
    notices,

    /** Inicio unificado (TRV-02): lo destacado de cada pilar y cuántos avisos quedan por ver. */
    async home(viewer: CenterViewer): Promise<Home> {
      const [items, { unread }] = await Promise.all([
        active(viewer.accountId).then((from) => collect(from, (s) => s.homeItems?.(viewer))),
        notices(viewer),
      ]);
      return { items: newestFirst<HomeItem>(items), unread };
    },

    /** Al abrir el centro, todo lo anterior queda visto. */
    markSeen: (accountId: string) => seen.markSeen(accountId, clock.now()),
  };
}

export type Center = ReturnType<typeof createCenter>;
