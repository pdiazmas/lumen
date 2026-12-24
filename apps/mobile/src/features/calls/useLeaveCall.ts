import { router, useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

const leave = () => {
  if (router.canGoBack()) router.back();
  else router.replace('/mensajes');
};

/**
 * Cierra la pantalla de la llamada cuando ya no hay llamada. Solo si es la que está a la vista: con
 * otra encima se cerraría esa, así que se espera a volver a ella.
 */
export function useLeaveCall(over: boolean): () => void {
  useFocusEffect(
    useCallback(() => {
      if (over) leave();
    }, [over]),
  );
  return leave;
}
