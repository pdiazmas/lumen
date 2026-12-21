import { goBack } from '@/shell/navigation';

/** Vuelve atrás; si se llegó por un enlace directo, a la portada de Social. */
export const leave = () => goBack('/social');
