import { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusedResource } from './useFocusedResource';

/**
 * Una lista por páginas que se pone al día al volver a la pantalla o tras un cambio. Se vuelven a
 * pedir todas las páginas ya leídas: en estas listas lo pendiente va delante, así que un cambio mueve
 * elementos de una página a otra y no basta con refrescar la primera.
 * `fetchPage` debe ser estable (useCallback).
 */
export function useFocusedList<T extends { id: string }>(
  fetchPage: (after?: string) => Promise<{ items: T[]; next?: string }>,
) {
  const pages = useRef(1);
  const load = useCallback(async () => {
    const items = new Map<string, T>();
    let next: string | undefined;
    let left = pages.current;
    do {
      const page = await fetchPage(next);
      for (const item of page.items) items.set(item.id, item);
      next = page.next;
      left -= 1;
    } while (next && left > 0);
    return { items: [...items.values()], next: next ?? null, of: fetchPage };
  }, [fetchPage]);
  // Otra lista empieza por su primera página.
  useEffect(() => {
    pages.current = 1;
  }, [fetchPage]);
  const { data: read, failed, missing, reload } = useFocusedResource(load);
  // Con otro filtro, lo leído antes no es lo que dice la pantalla: hasta que llegue lo suyo, nada.
  const data = read?.of === fetchPage ? read : null;
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(false);
  const more = () => {
    if (busy) return;
    pages.current += 1;
    setBusy(true);
    setAsked(true);
    void reload().finally(() => setBusy(false));
  };
  return {
    items: data?.items ?? null,
    next: data?.next ?? null,
    failed,
    missing,
    reload,
    busy,
    more,
    /** Falló al pedir más: lo que ya había sigue a la vista. */
    moreFailed: asked && failed && data !== null && !busy,
  };
}
