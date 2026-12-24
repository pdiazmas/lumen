import { router } from 'expo-router';
import { isCompiled } from '@/pillars/registry';

/** El empleo en restaurantes solo se ofrece en las versiones que llevan Trabajo (TRA-29). */
export const hasVenueJobs = () => isCompiled('trabajo');

/** Las ofertas abiertas de un restaurante. */
export function openVenueJobs(restaurantId: string, name: string) {
  router.push({
    pathname: '/trabajo/restaurante/[id]',
    params: { id: restaurantId, nombre: name },
  });
}

/** «Mis empresas» para elegir cuál es este restaurante; sus ofertas saldrán en su ficha. */
export function linkVenueCompany(restaurantId: string, name: string) {
  router.push({
    pathname: '/trabajo/empresas',
    params: { restaurante: restaurantId, nombre: name },
  });
}
