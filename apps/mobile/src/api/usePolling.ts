import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { AppState } from 'react-native';

/**
 * Vuelve a cargar cada `ms` mientras la pantalla está delante; tapada por otra o con la app en
 * segundo plano, no pide nada.
 */
export function usePolling(reload: () => Promise<void>, ms: number, active = true) {
  useFocusEffect(
    useCallback(() => {
      if (!active) return undefined;
      const timer = setInterval(() => {
        if (AppState.currentState === 'active') void reload();
      }, ms);
      return () => clearInterval(timer);
    }, [reload, ms, active]),
  );
}
