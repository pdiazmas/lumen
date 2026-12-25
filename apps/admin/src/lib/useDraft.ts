'use client';
import { useCallback, useState } from 'react';
import { drafts } from './session';

/**
 * Texto a medio escribir de un caso. Sobrevive a una sesión caducada y a una recarga, solo en esta
 * pestaña; `sent` lo quita, salvo lo que se haya seguido escribiendo mientras se enviaba.
 */
export function useDraft(key: string) {
  const [text, setText] = useState(() => drafts.get(key));
  const write = useCallback(
    (value: string) => {
      drafts.set(key, value);
      setText(value);
    },
    [key],
  );
  const sent = (value: string) => {
    if (drafts.get(key) === value) write('');
  };
  return { text, write, sent };
}
