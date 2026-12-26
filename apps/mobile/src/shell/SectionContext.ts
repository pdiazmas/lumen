import { createContext, useContext } from 'react';

/**
 * Una pantalla que es página de las secciones de su pilar (`SectionPager`): las pestañas y el
 * margen de arriba los pone el paginador, y `active` dice si es la página que se está viendo.
 * `entry` dice si es la página por la que se entró.
 * Las pestañas van superpuestas: `inset` es el sitio que ocupan arriba mientras están a la vista.
 */
export const SectionContext = createContext<{
  active: boolean;
  entry: boolean;
  inset: number;
} | null>(null);

export const useSectionPage = () => useContext(SectionContext);
