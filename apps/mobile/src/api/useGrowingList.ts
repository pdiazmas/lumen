import { useCallback, useState } from 'react';
import { useAction } from './useAction';
import { useFocusedResource } from './useFocusedResource';

/**
 * Una lista por páginas que solo crece por arriba (pedidos, cobros): al pedir más se pide solo la
 * página siguiente, y al volver a la pantalla se pone al día la primera. Si lo pendiente cambia de
 * sitio, useFocusedList.
 * `fetchPage` debe ser estable (useCallback).
 */
export function useGrowingList<Page extends { items: { id: string }[]; next?: string }>(
  fetchPage: (before?: string) => Promise<Page>,
) {
  type T = Page['items'][number];
  const {
    data: read,
    failed,
    missing,
    reload,
  } = useFocusedResource(
    useCallback(async () => ({ of: fetchPage, page: await fetchPage() }), [fetchPage]),
  );
  /** Todo lo que se veía al pedir más. */
  const [older, setOlder] = useState<{ of: typeof fetchPage; items: T[]; next?: string } | null>(
    null,
  );
  const first = read?.of === fetchPage ? read.page : null;
  const recent: T[] = first?.items ?? [];
  const known = new Set(recent.map(({ id }) => id));
  // Si ha entrado más de una página desde entonces faltarían las de en medio: se empieza otra vez.
  const kept =
    older?.of === fetchPage && older.items.some(({ id }) => known.has(id)) ? older : null;
  const items = [...recent, ...(kept?.items.filter(({ id }) => !known.has(id)) ?? [])];
  const next = (kept ? kept.next : first?.next) ?? null;
  const more = useAction(async (before: string) => {
    const page = await fetchPage(before);
    setOlder({ of: fetchPage, items: [...items, ...page.items], next: page.next });
  });
  return {
    items: first ? items : null,
    /** La primera página entera, con lo que traiga además de la lista. */
    first,
    next,
    failed,
    missing,
    reload,
    busy: more.busy,
    more: () => {
      if (next) void more.run(next);
    },
    moreFailed: !!more.error,
  };
}
