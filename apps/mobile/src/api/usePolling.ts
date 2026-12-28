import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { AppState } from 'react-native';

/**
 * Vuelve a cargar cada `ms` mientras la pantalla está delante; tapada por otra o con la app en
 * segundo plano, no pide nada. Con la red lenta espera a la respuesta anterior: si cada petición
 * dejara sin efecto a la de antes, la pantalla no se pondría al día nunca.
 */
export function usePolling(reload: () => Promise<void>, ms: number, active = true) {
  useFocusEffect(
    useCallback(() => {
      if (!active) return undefined;
      let busy = false;
      const timer = setInterval(() => {
        if (busy || AppState.currentState !== 'active') return;
        busy = true;
        void reload().finally(() => {
          busy = false;
        });
      }, ms);
      return () => clearInterval(timer);
    }, [reload, ms, active]),
  );
}
