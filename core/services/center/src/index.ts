import type {
  CenterSource,
  CenterViewer,
  Home,
  HomeItem,
  Notice,
  NoticeKind,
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
  /** Nunca retrocede: dos móviles pueden marcar en cualquier orden. */
  markSeen(accountId: string, at: Date): Promise<void>;
}

/** Qué pilares quiere ver cada persona (NUC-16). */
export type TopicPrefs = (accountId: string) => Promise<Record<NotificationTopic, boolean>>;

export interface CenterOptions {
  sources: CenterSource[];
  seen: SeenStore;
  topics: TopicPrefs;
  /** Una fuente ha fallado o no ha contestado a tiempo: para dejar rastro, sin datos de nadie. */
  onFailure?: (topic: NoticeTopic, error: unknown) => void;
  timeoutMs?: number;
}

type Prefs = Record<NotificationTopic, boolean>;

/** Aunque se apague la Tienda: LUMEN ha retirado algo que esa persona compró (DSA art. 32). */
const ALWAYS: NoticeKind = 'tienda.recalled';

/** Los avisos de seguridad llegan siempre; los de cada pilar, si la persona no los ha apagado. */
const enabled = (topic: NoticeTopic, prefs: Prefs) => topic === 'seguridad' || prefs[topic];
const wanted = ({ topic, kind }: Notice, prefs: Prefs) => kind === ALWAYS || enabled(topic, prefs);

const newestFirst = <T extends { at: string }>(items: T[]) =>
  items.sort((a, b) => b.at.localeCompare(a.at));

/**
 * Los más recientes hasta el tope, con los de seguridad siempre dentro: cien comentarios no pueden
 * esconder una sesión nueva.
 */
function capped(notices: Notice[]): Notice[] {
  const isSecurity = (n: Notice) => n.topic === 'seguridad';
  const security = newestFirst(notices.filter(isSecurity)).slice(0, NOTICES_MAX);
  const rest = newestFirst(notices.filter((n) => !isSecurity(n)));
  return newestFirst([...security, ...rest.slice(0, NOTICES_MAX - security.length)]);
}

function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('CENTER_SOURCE_TIMEOUT')), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

type Read<T> = (source: CenterSource) => Promise<T[]> | undefined;

/**
 * Junta lo que aporta cada fuente sin guardar nada de los pilares (D-93). Si una fuente falla, el
 * resto se sigue enseñando y se dice cuál falta: un pilar caído no deja a nadie sin avisos de
 * seguridad ni hace pasar por vistos los suyos.
 */
export function createCenter({ sources, seen, topics, ...options }: CenterOptions) {
  const timeoutMs = options.timeoutMs ?? SOURCE_TIMEOUT_MS;

  async function collect<T>(from: CenterSource[], read: Read<T>) {
    const failed = new Set<NoticeTopic>();
    const one = async (source: CenterSource): Promise<T[]> => {
      try {
        return await withTimeout(read(source) ?? Promise.resolve([]), timeoutMs);
      } catch (error) {
        options.onFailure?.(source.topic, error);
        failed.add(source.topic);
        return [];
      }
    };
    const items = (await Promise.all(from.map(one))).flat();
    return { items, failed: [...failed] };
  }

  async function noticesFrom(
    prefs: Prefs,
    viewer: CenterViewer,
    adapt: (notice: Notice) => Notice | null = (notice) => notice,
  ): Promise<Notices> {
    const from = sources.filter(({ topic }) => topic === 'tienda' || enabled(topic, prefs));
    const [{ items, failed }, seenAt] = await Promise.all([
      collect(from, (s) => s.notices?.(viewer)),
      seen.seenAt(viewer.accountId),
    ]);
    const chosen = items.filter((item) => wanted(item, prefs));
    const shown = capped(chosen.flatMap((item) => adapt(item) ?? []));
    const since = seenAt?.toISOString() ?? '';
    return {
      notices: shown,
      unread: shown.filter((n) => n.at > since).length,
      ...(failed.length ? { failed } : {}),
    };
  }

  return {
    /** `adapt` cambia o quita avisos para una app que no los conoce todos; lo quitado no cuenta. */
    notices: async (viewer: CenterViewer, adapt?: (notice: Notice) => Notice | null) =>
      noticesFrom(await topics(viewer.accountId), viewer, adapt),

    /** Inicio unificado (TRV-02): lo destacado de cada pilar y cuántos avisos quedan por ver. */
    async home(viewer: CenterViewer): Promise<Home> {
      // Las preferencias se leen una vez para las dos mitades (EST-61).
      const prefs = await topics(viewer.accountId);
      const [cards, { unread, failed: silent = [] }] = await Promise.all([
        // Apagar los avisos de un pilar no esconde lo que tiene pendiente en él.
        collect(sources, (s) => s.homeItems?.(viewer)),
        noticesFrom(prefs, viewer),
      ]);
      const failed = [...new Set([...cards.failed, ...silent])];
      return {
        items: newestFirst<HomeItem>(cards.items),
        unread,
        ...(failed.length ? { failed } : {}),
      };
    },
  };
}

/**
 * Al abrir el centro queda visto lo enseñado: `until` es la fecha del aviso más reciente que
 * recibió la app, así lo que llega entre leer y marcar sigue sin ver. Sin él, hasta ahora.
 */
export const markSeen = (seen: SeenStore, accountId: string, now: Date, until?: Date) =>
  seen.markSeen(accountId, until && until < now ? until : now);
