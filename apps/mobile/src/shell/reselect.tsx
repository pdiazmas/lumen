import { useFocusEffect } from 'expo-router';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useState,
  type ReactNode,
} from 'react';

type Runs = Set<() => void>;

const ReselectContext = createContext<Runs | null>(null);
/** Lo que hace la pantalla que se está viendo. */
let shown: Runs | null = null;

/** Se ha tocado en la barra o en el menú lo que ya está abierto: vuelve a su principio. */
export const reselect = () => shown?.forEach((run) => run());

/** Cada pantalla de la pila con lo suyo: solo contesta la que tiene el foco. */
export function ReselectScope({ children }: { children: ReactNode }) {
  const [runs] = useState<Runs>(() => new Set());
  useFocusEffect(
    useCallback(() => {
      shown = runs;
      return () => {
        if (shown === runs) shown = null;
      };
    }, [runs]),
  );
  return <ReselectContext.Provider value={runs}>{children}</ReselectContext.Provider>;
}

/** Qué hacer al volver a tocar lo que está abierto. Fuera de la pila de la app no hace nada. */
export function useReselect(run: () => void) {
  const runs = useContext(ReselectContext);
  const latest = useEffectEvent(run);
  useEffect(() => {
    if (!runs) return undefined;
    const call = () => latest();
    runs.add(call);
    return () => void runs.delete(call);
  }, [runs]);
}
