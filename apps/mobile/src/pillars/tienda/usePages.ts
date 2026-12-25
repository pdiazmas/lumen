import { useCallback, useState } from 'react';
import { useFocusedResource } from '@/api/useFocusedResource';

/**
 * Pedidos o ventas, por páginas. Al volver a la pantalla se piden otra vez todas las que ya se
 * estaban viendo: el estado de un pedido cambia y la lista no puede quedarse vieja.
 */
export function usePages<T>(
  load: (page: number) => Promise<{ orders: T[]; nextPage: number | null }>,
) {
  const [pages, setPages] = useState(1);
  const { data, failed, reload } = useFocusedResource(
    useCallback(async () => {
      const loaded = await Promise.all(Array.from({ length: pages }, (_, page) => load(page)));
      return { orders: loaded.flatMap(({ orders }) => orders), next: loaded.at(-1)!.nextPage };
    }, [load, pages]),
  );
  const next = data?.next ?? null;
  return {
    orders: data?.orders ?? null,
    failed: failed && !data,
    reload,
    /** Pide la siguiente página; nulo si ya están todas. */
    more: next === null ? null : () => setPages(next + 1),
  };
}
