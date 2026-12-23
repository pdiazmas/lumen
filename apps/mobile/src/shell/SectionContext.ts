import { createContext, useContext } from 'react';

/**
 * Una pantalla que es página de las secciones de su pilar (`SectionPager`): las pestañas y el
 * margen de arriba los pone el paginador, y `active` dice si es la página que se está viendo.
 */
export const SectionContext = createContext<{ active: boolean } | null>(null);

export const useSectionPage = () => useContext(SectionContext);
