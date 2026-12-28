import { router, useNavigation, type Href } from 'expo-router';

/** Vuelve atrás; si se llegó por un enlace directo, a `fallback` (la portada del pilar). */
export const goBack = (fallback: Href) =>
  router.canGoBack() ? router.back() : router.replace(fallback);

/**
 * Cierra todo lo abierto de una persona (chat, ficha, match) y vuelve a lo que había antes: tras
 * bloquearla o denunciarla, «atrás» no puede llevar otra vez a su chat. Sin nada antes, a `fallback`.
 */
export function useLeavePerson(id: string, fallback: Href) {
  const navigation = useNavigation();
  return () => {
    const { routes } = navigation.getState()!;
    const first = routes.findIndex(({ params }) => (params as { id?: string })?.id === id);
    if (first > 0) return router.dismiss(routes.length - first);
    if (router.canDismiss()) router.dismissAll();
    router.replace(fallback);
  };
}
