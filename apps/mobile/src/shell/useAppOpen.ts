import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

const subscribe = (changed: () => void) => {
  const listener = AppState.addEventListener('change', changed);
  return () => listener.remove();
};
const isOpen = () => AppState.currentState !== 'background';

/** Si la app está a la vista: en segundo plano no corre nada que tenga que verse. */
export const useAppOpen = () => useSyncExternalStore(subscribe, isOpen, isOpen);
