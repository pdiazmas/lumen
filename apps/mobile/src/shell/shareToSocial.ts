import type { LumenTagRef } from '@lumen/contracts';
import { router } from 'expo-router';
import { isCompiled } from '@/pillars/registry';

/** Solo se ofrece compartir en Social en las versiones que llevan Social. */
export const canShareToSocial = () => isCompiled('social');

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
