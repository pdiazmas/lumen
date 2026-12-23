import type { SectionPages } from '@/shell/SectionPager';
import Home from './index';
import Cards from './Cards';
import Payees from './Payees';
import Pots from './Pots';

/** Las secciones de este pilar que se deslizan de lado bajo sus pestañas. */
export const sections: SectionPages = {
  '/banco': Home,
  '/banco/tarjetas': Cards,
  '/banco/enviar': Payees,
  '/banco/huchas': Pots,
};
