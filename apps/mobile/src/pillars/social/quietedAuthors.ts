import { useEffect, useRef } from 'react';
import { create } from 'zustand';

const useQuieted = create<{ last: { accountId: string } | null }>(() => ({ last: null }));

/** Cuenta recién silenciada o bloqueada: lo suyo sale de las listas mezcladas ya cargadas. */
export const markQuieted = (accountId: string) => useQuieted.setState({ last: { accountId } });

/** Avisa a una lista abierta de cada cuenta que se silencia o bloquea a partir de ahora. */
export function useQuietedAuthor(onQuieted: (accountId: string) => void) {
  const last = useQuieted((s) => s.last);
  const seen = useRef(last);
  const latest = useRef(onQuieted);
  latest.current = onQuieted;
  useEffect(() => {
    if (!last || seen.current === last) return;
    seen.current = last;
    latest.current(last.accountId);
  }, [last]);
}
