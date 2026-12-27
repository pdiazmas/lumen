import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusedResource } from './useFocusedResource';

/**
 * Una lista por páginas que se pone al día al volver a la pantalla o tras un cambio. «Ver más» pide
 * solo la siguiente. Al ponerla al día se vuelven a pedir todas las ya leídas: en estas listas lo
 * pendiente va delante, así que un cambio mueve elementos de una página a otra y no basta con
 * refrescar la primera.
 * `fetchPage` debe ser estable (useCallback).
 */
export function useFocusedList<Page extends { items: { id: string }[]; next?: string }>(
  fetchPage: (after?: string) => Promise<Page>,
) {
  type T = Page['items'][number];
  const pages = useRef(1);
  /** Falló al pedir más: lo que ya había sigue a la vista. */
  const [moreFailed, setMoreFailed] = useState(false);
  const load = useCallback(async () => {
    const items = new Map<string, T>();
    let first: Page | undefined;
    let next: string | undefined;
    let left = pages.current;
    do {
      const page = await fetchPage(next);
      first ??= page;
      for (const item of page.items) items.set(item.id, item);
      next = page.next;
      left -= 1;
    } while (next && left > 0);
    setMoreFailed(false);
    return { items: [...items.values()], next: next ?? null, first: first!, of: fetchPage };
  }, [fetchPage]);
  // Otra lista empieza por su primera página.
  useEffect(() => {
    pages.current = 1;
  }, [fetchPage]);
  const { data: read, failed, missing, reload, replace } = useFocusedResource(load);
  // Con otro filtro, lo leído antes no es lo que dice la pantalla: hasta que llegue lo suyo, nada.
  const data = read?.of === fetchPage ? read : null;
  const latest = useRef(read);
  latest.current = read;
  const [busy, setBusy] = useState(false);
  const askMore = async () => {
    if (busy || !data?.next) return;
    setBusy(true);
    setMoreFailed(false);
    try {
      const page = await fetchPage(data.next);
      if (latest.current?.of !== fetchPage) return;
      pages.current += 1;
      // Si mientras tanto se ha puesto al día, esta página ya no sigue a lo que se ve.
      if (latest.current !== data) return await reload();
      const items = new Map<string, T>([...data.items, ...page.items].map((x) => [x.id, x]));
      replace({ ...data, items: [...items.values()], next: page.next ?? null });
    } catch {
      setMoreFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return {
    items: data?.items ?? null,
    /** La primera página entera, con lo que traiga además de la lista. */
    first: data?.first ?? null,
    next: data?.next ?? null,
    failed,
    missing,
    reload,
    busy,
    more: () => void askMore(),
    moreFailed: moreFailed && data !== null,
  };
}
