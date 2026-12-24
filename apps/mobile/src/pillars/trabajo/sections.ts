import type { SectionPages } from '@/shell/SectionPager';
import Home from './index';
import Applications from './Applications';
import Profile from './Profile';

/** Las secciones de este pilar que se deslizan de lado bajo sus pestañas. */
export const sections: SectionPages = {
  '/trabajo': Home,
  '/trabajo/candidaturas': Applications,
  '/trabajo/perfil': Profile,
};
