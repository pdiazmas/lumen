import { create } from 'zustand';
import type { Animated } from 'react-native';
import type { AppPillar } from '@/pillars/registry';
import { ACCOUNT_LINKS } from './accountLinks';
import { PILLAR_BARS } from './pillarBars';

/** Pantallas a pantalla completa (chat, llamada, cámara): sin menús, como en su diseño. */
const IMMERSIVE = [
  /^\/social\/(camara|crear|publicar|editor-video|historias|nueva-historia)/,
  /^\/citas\/cita-en-curso/,
  // Se abre desde un chat de Citas: sin las secciones de Comida.
  /^\/comida\/plan/,
];
const isImmersive = (path: string) => IMMERSIVE.some((r) => r.test(path));

/** Vídeo a pantalla completa sobre las secciones: van en oscuro y sin la barra de pilares encima. */
export const isOnMedia = (path: string) => path === '/social/reels';

/** Inicio no tiene secciones: la barra de pilares se queda abajo, en su sitio. */
export const isHome = (path: string) => path === '/inicio';

const ROOTS = new Set<string>([
  ...ACCOUNT_LINKS.map(({ href }) => href),
  ...Object.values(PILLAR_BARS).flatMap((links) => links.map(({ href }) => href)),
]);

/**
 * La barra de pilares va arriba en las portadas: las secciones y lo de la cuenta. En un detalle su
 * sitio es de la cabecera, con la flecha.
 */
export const hasTopBar = (path: string) =>
  ROOTS.has(path) && !isImmersive(path) && !isOnMedia(path);

/** El pilar cuyas secciones van abajo: en todas sus pantallas, también en los detalles. */
export function sectionsOf(path: string): AppPillar | null {
  const pillar = path.split('/')[1] as AppPillar;
  return PILLAR_BARS[pillar] && !isImmersive(path) ? pillar : null;
}

/** El paginador abierto de un pilar, para que sus pestañas lo sigan y lo muevan. */
export interface OpenPager {
  /** La ruta en la que está montado. */
  home: string;
  /** Rutas de las secciones que pasan de lado, en orden. */
  paged: string[];
  index: number;
  /** Desplazamiento lateral en puntos: el resalte va al ritmo del dedo. */
  x: Animated.Value;
  show: (to: number, animated: boolean) => void;
}

export const usePagers = create<Partial<Record<AppPillar, OpenPager>>>(() => ({}));
