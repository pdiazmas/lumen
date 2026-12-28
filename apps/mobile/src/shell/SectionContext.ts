import { createContext, useContext } from 'react';

/**
 * Una pantalla que es página de las secciones de su pilar (`SectionPager`): `active` dice si es
 * la página que se está viendo y `entry`, si es la página por la que se entró.
 */
export const SectionContext = createContext<{
  active: boolean;
  entry: boolean;
} | null>(null);

export const useSectionPage = () => useContext(SectionContext);
