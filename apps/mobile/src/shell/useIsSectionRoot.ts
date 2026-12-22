import { usePathname } from 'expo-router';
import { useState } from 'react';
import { PILLAR_BARS } from './pillarBars';

const SECTION_ROOTS = new Set(
  Object.values(PILLAR_BARS).flatMap((links) => links.map((link) => link.href)),
);

/**
 * Si esta pantalla es una sección de la barra de su pilar. La ruta se mira una vez, al abrirse la
 * pantalla: las de debajo de la pila siguen montadas y no deben cambiar con la de encima.
 */
export function useIsSectionRoot(): boolean {
  const pathname = usePathname();
  const [root] = useState(() => SECTION_ROOTS.has(pathname));
  return root;
}
