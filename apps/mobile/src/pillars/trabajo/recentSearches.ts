import { create } from 'zustand';
import { secureValue } from '@/state/secureValue';
import { useSession } from '@/state/session';

export const RECENT_SEARCHES_MAX = 5;

/** La búsqueda nueva va delante; repetirla (con otras mayúsculas) no la duplica. */
export function withSearch(terms: string[], term: string): string[] {
  const clean = term.trim();
  if (!clean) return terms;
  const others = terms.filter((item) => item.toLowerCase() !== clean.toLowerCase());
  return [clean, ...others].slice(0, RECENT_SEARCHES_MAX);
}

const stored = secureValue<string[]>('lumen.trabajo.busquedas');

interface RecentSearches {
  terms: string[];
  remember: (term: string) => void;
  clear: () => void;
}

/**
 * Últimas búsquedas de empleo (TRA-07). Solo viven en este móvil: no se mandan al servidor y se
 * borran al cerrar sesión.
 */
export const useRecentSearches = create<RecentSearches>((set, get) => ({
  terms: [],
  remember(term) {
    const terms = withSearch(get().terms, term);
    set({ terms });
    void stored.save(terms).catch(() => undefined);
  },
  clear() {
    set({ terms: [] });
    void stored.clear().catch(() => undefined);
  },
}));

/** Recupera las búsquedas guardadas al abrir Trabajo por primera vez. */
let restored = false;
export async function restoreRecentSearches(): Promise<void> {
  if (restored) return;
  restored = true;
  const terms = await stored.load().catch(() => null);
  if (terms?.length && !useRecentSearches.getState().terms.length)
    useRecentSearches.setState({ terms });
}

useSession.subscribe((state) => {
  if (state.status === 'signedOut') useRecentSearches.getState().clear();
});
