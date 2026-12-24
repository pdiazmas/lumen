import type { SectionPages } from '@/shell/SectionPager';
import Home from './index';
import Orders from './Orders';
import Cart from './Cart';
import Sell from './Sell';

/** Las secciones de este pilar que se deslizan de lado bajo sus pestañas. */
export const sections: SectionPages = {
  '/tienda': Home,
  '/tienda/pedidos': Orders,
  '/tienda/carrito': Cart,
  '/tienda/vender': Sell,
};
