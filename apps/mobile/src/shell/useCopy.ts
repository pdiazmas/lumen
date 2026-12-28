import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';

/** Lo que se ve «Copiado» antes de volver a ofrecerlo. */
const SHOWN_MS = 2500;

/** Copiar un texto y decirlo un momento con `copied`. */
export function useCopy() {
  const [times, setTimes] = useState(0);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!times) return undefined;
    setCopied(true);
    const timer = setTimeout(() => setCopied(false), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [times]);
  const copy = async (text: string) => {
    await Clipboard.setStringAsync(text);
    setTimes((n) => n + 1);
  };
  return { copy, copied };
}
