import { STAFF_CALL_MINUTES } from '@lumen/contracts';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { AppState } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { bancoApi } from './api';

const POLL_MS = 5000;

/**
 * Seguridad de la cuenta al día mientras se mira la pantalla (BAN-31): se vuelve a preguntar cada
 * pocos segundos y al volver a la app, porque la llamada puede empezar o acabar con ella abierta.
 */
export function useSecurity() {
  const { data, failed, reload } = useFocusedResource(bancoApi.security);
  useFocusEffect(
    useCallback(() => {
      const timer = setInterval(() => {
        if (AppState.currentState !== 'background') void reload();
      }, POLL_MS);
      const app = AppState.addEventListener('change', (state) => {
        if (state === 'active') void reload();
      });
      return () => {
        clearInterval(timer);
        app.remove();
      };
    }, [reload]),
  );
  const since = data?.staffCallSince;
  const recent = !!since && Date.now() - new Date(since).getTime() < STAFF_CALL_MINUTES * 60_000;
  return {
    heldUntil: data?.heldUntil ?? null,
    /** `null`: ahora mismo no se sabe. Con un dato viejo nunca se dice que la llamada es nuestra. */
    calling: data && !failed ? recent : null,
    failed,
    reload,
  };
}
