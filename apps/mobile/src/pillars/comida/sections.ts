import type { SectionPages } from '@/shell/SectionPager';
import Home from './index';
import Orders from './Orders';
import Cart from './Cart';
import Addresses from './Addresses';

/** Las secciones de este pilar que se deslizan de lado bajo sus pestañas. */
export const sections: SectionPages = {
  '/comida': Home,
  '/comida/pedidos': Orders,
  '/comida/carrito': Cart,
  '/comida/direcciones': Addresses,
};
