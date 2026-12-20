import { router } from 'expo-router';

/** Vuelve atrás; si se llegó por un enlace directo, a la portada de Social. */
export const leave = () => (router.canGoBack() ? router.back() : router.replace('/social'));
