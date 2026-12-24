import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

/** Vuelve a cargar cada `ms` mientras la pantalla está delante; tapada por otra, no pide nada. */
export function usePolling(reload: () => Promise<void>, ms: number, active = true) {
  useFocusEffect(
    useCallback(() => {
      if (!active) return undefined;
      const timer = setInterval(() => void reload(), ms);
      return () => clearInterval(timer);
    }, [reload, ms, active]),
  );
}
