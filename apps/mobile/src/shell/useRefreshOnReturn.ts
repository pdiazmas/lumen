import { useEffect } from 'react';
import { refreshVisible } from '@/api/visible';
import { AWAY_MS, onReturn } from './onReturn';

/** Al volver a la app después de un rato, lo que hay a la vista se pone al día: el foco no cambia. */
export function useRefreshOnReturn() {
  useEffect(() => onReturn((away) => void (away >= AWAY_MS && refreshVisible())), []);
}
