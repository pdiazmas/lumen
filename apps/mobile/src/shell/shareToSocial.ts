import type { LumenTagRef } from '@lumen/contracts';
import { router } from 'expo-router';
import { isCompiled } from '@/pillars/registry';

/** Solo se ofrece compartir en Social en las versiones que llevan Social. */
export const canShareToSocial = () => isCompiled('social');

/** Los anuncios en reels de un restaurante o de una tienda propios (EMP-06). */
export function openVenueAds(id: string, name: string, kind: 'restaurante' | 'tienda') {
  router.push({ pathname: '/social/anuncios/[id]', params: { id, nombre: name, tipo: kind } });
}

/** Las publicaciones de Social que etiquetan ese restaurante u oferta (SOC-23). */
export function openSocialTagged({ kind, id }: LumenTagRef, name: string) {
  router.push({ pathname: '/social/etiquetado', params: { tipo: kind, id, nombre: name } });
}

/**
 * Abre «Nueva publicación» con un restaurante o una oferta ya etiquetados (SOC-21). El nombre solo
 * sirve para enseñarlo mientras se prepara: el que se publica lo pone el servidor.
 */
export function shareToSocial({ kind, id }: LumenTagRef, name: string) {
  router.push({
    pathname: '/social/crear',
    params: { etiqueta: kind, etiquetaId: id, etiquetaNombre: name },
  });
}
