import { create } from 'zustand';

/**
 * Sube cada vez que llegan avisos nuevos con la app abierta. La campana de Inicio y el propio
 * centro lo miran para ponerse al día sin esperar a que se vuelva a entrar en ellos.
 */
export const useFreshNotices = create<{ arrivals: number }>(() => ({ arrivals: 0 }));

export const noticesArrived = () =>
  useFreshNotices.setState(({ arrivals }) => ({ arrivals: arrivals + 1 }));
