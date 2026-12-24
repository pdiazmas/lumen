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
/** Lo que se espera a un pilar antes de seguir sin él (EST-61): uno lento no frena Inicio. */
export const SOURCE_TIMEOUT_MS = 4000;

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
  /** Una fuente ha fallado o no ha contestado a tiempo: para dejar rastro, sin datos de nadie. */
  onFailure?: (topic: NoticeTopic, error: unknown) => void;
  timeoutMs?: number;
}

/**
 * Los avisos de seguridad y los de la Tienda (el estado de un pedido propio, nunca publicidad)
 * llegan siempre; los de cada pilar, si la persona no los ha apagado.
 */
const enabled = (topic: NoticeTopic, prefs: Record<NotificationTopic, boolean>) =>
  topic === 'seguridad' || topic === 'tienda' || prefs[topic];

const newestFirst = <T extends { at: string }>(items: T[]) =>
  items.sort((a, b) => b.at.localeCompare(a.at));

/**
 * Junta lo que aporta cada fuente sin guardar nada de los pilares (D-93). Si una fuente falla, el
 * resto se sigue enseñando: un pilar caído no deja a nadie sin avisos de seguridad.
 */
function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('CENTER_SOURCE_TIMEOUT')), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

type Read<T> = (source: CenterSource) => Promise<T[]> | undefined;

export function createCenter({ sources, seen, topics, clock, ...options }: CenterOptions) {
  const timeoutMs = options.timeoutMs ?? SOURCE_TIMEOUT_MS;

  const active = async (accountId: string) => {
    const prefs = await topics(accountId);
    return sources.filter((s) => enabled(s.topic, prefs));
  };

  async function collect<T>(from: CenterSource[], read: Read<T>): Promise<T[]> {
    const one = async (source: CenterSource): Promise<T[]> => {
      try {
        return await withTimeout(read(source) ?? Promise.resolve([]), timeoutMs);
      } catch (error) {
        options.onFailure?.(source.topic, error);
        return [];
      }
    };
    return (await Promise.all(from.map(one))).flat();
  }

  async function noticesFrom(from: CenterSource[], viewer: CenterViewer): Promise<Notices> {
    const [list, seenAt] = await Promise.all([
      collect(from, (s) => s.notices?.(viewer)),
      seen.seenAt(viewer.accountId),
    ]);
    const shown: Notice[] = newestFirst(list).slice(0, NOTICES_MAX);
    const since = seenAt?.toISOString() ?? '';
    return { notices: shown, unread: shown.filter((n) => n.at > since).length };
  }

  return {
    notices: async (viewer: CenterViewer) => noticesFrom(await active(viewer.accountId), viewer),

    /** Inicio unificado (TRV-02): lo destacado de cada pilar y cuántos avisos quedan por ver. */
    async home(viewer: CenterViewer): Promise<Home> {
      // Las preferencias se leen una vez para las dos mitades (EST-61).
      const from = await active(viewer.accountId);
      const [items, { unread }] = await Promise.all([
        collect(from, (s) => s.homeItems?.(viewer)),
        noticesFrom(from, viewer),
      ]);
      return { items: newestFirst<HomeItem>(items), unread };
    },

    /** Al abrir el centro, todo lo anterior queda visto. */
    markSeen: (accountId: string) => seen.markSeen(accountId, clock.now()),
  };
}

export type Center = ReturnType<typeof createCenter>;
