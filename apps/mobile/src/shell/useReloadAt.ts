import { useEffect } from 'react';
import { useAppOpen } from './useAppOpen';

/** Para no preguntar un instante antes de la hora: el temporizador no es exacto. */
const MARGIN_MS = 250;
/** Lo más que aguanta un temporizador (unos 24 días). */
const MAX_WAIT_MS = 2 ** 31 - 1;

/**
 * Con la pantalla abierta, vuelve a cargar cuando llega `at` y al volver a la app: en segundo plano
 * los temporizadores se paran, y puede haber cambiado un permiso en los ajustes del móvil.
 */
export function useReloadAt(at: string | null, reload: () => Promise<unknown>) {
  const open = useAppOpen();
  useEffect(() => {
    if (open) return undefined;
    return () => void reload();
  }, [open, reload]);
  useEffect(() => {
    if (!open || !at) return undefined;
    const wait = Math.max(0, Date.parse(at) - Date.now()) + MARGIN_MS;
    const timer = setTimeout(() => void reload(), Math.min(wait, MAX_WAIT_MS));
    return () => clearTimeout(timer);
  }, [open, at, reload]);
}
