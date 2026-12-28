import type { SectionPages } from '@/shell/SectionPager';
import Feed from './Feed';
import Explore from './Explore';
import Profile from './Profile';

/** Las secciones de este pilar que se deslizan de lado bajo sus pestañas. */
export const sections: SectionPages = {
  '/social': Feed,
  '/social/explorar': Explore,
  '/social/perfil': Profile,
};
