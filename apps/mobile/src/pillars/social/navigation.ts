import { router } from 'expo-router';
import { goBack } from '@/shell/navigation';

/** Vuelve atrás; si se llegó por un enlace directo, a la portada de Social. */
export const leave = () => goBack('/social');

export const openProfile = (username: string) =>
  router.push({ pathname: '/social/perfil/[usuario]', params: { usuario: username } });
