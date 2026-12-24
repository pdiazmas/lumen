import { router, type Href } from 'expo-router';

/** Vuelve atrás; si se llegó por un enlace directo, a `fallback` (la portada del pilar). */
export const goBack = (fallback: Href) =>
  router.canGoBack() ? router.back() : router.replace(fallback);
