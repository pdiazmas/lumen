import type { AnyIconName } from '@lumen/ui';
import type { AppPillar } from '@/pillars/registry';

export interface BarLink {
  /** Clave del texto en `nav.bar.<pilar>.<key>`. */
  key: string;
  icon: AnyIconName;
  href: string;
}

/**
 * La barra inferior de cada pilar (TRV-01): dentro de un pilar se ven sus secciones, no los otros
 * pilares, para que cada uno se sienta como su propia app. Un pilar sin secciones usa la general.
 */
export const PILLAR_BARS: Partial<Record<AppPillar, BarLink[]>> = {
  social: [
    { key: 'feed', icon: 'social', href: '/social' },
    { key: 'explore', icon: 'buscar', href: '/social/explorar' },
    { key: 'create', icon: 'plusSquare', href: '/social/crear' },
    { key: 'reels', icon: 'video', href: '/social/reels' },
    { key: 'profile', icon: 'perfil', href: '/social/perfil' },
  ],
  banco: [
    { key: 'account', icon: 'banco', href: '/banco' },
    { key: 'cards', icon: 'tarjeta', href: '/banco/tarjetas' },
    { key: 'send', icon: 'enviar', href: '/banco/enviar' },
    { key: 'pots', icon: 'hucha', href: '/banco/huchas' },
  ],
  trabajo: [
    { key: 'jobs', icon: 'trabajo', href: '/trabajo' },
    { key: 'applications', icon: 'documento', href: '/trabajo/candidaturas' },
    { key: 'profile', icon: 'perfil', href: '/trabajo/perfil' },
  ],
  citas: [
    { key: 'discover', icon: 'citas', href: '/citas' },
    { key: 'likes', icon: 'me-gusta', href: '/citas/likes' },
    { key: 'matches', icon: 'chat', href: '/citas/matches' },
    { key: 'profile', icon: 'perfil', href: '/citas/mi-perfil' },
  ],
  comida: [
    { key: 'restaurants', icon: 'comida', href: '/comida' },
    { key: 'orders', icon: 'documento', href: '/comida/pedidos' },
    { key: 'cart', icon: 'carrito', href: '/comida/carrito' },
    { key: 'addresses', icon: 'ubicacion', href: '/comida/direcciones' },
  ],
  tienda: [
    { key: 'discover', icon: 'tienda', href: '/tienda' },
    { key: 'orders', icon: 'documento', href: '/tienda/pedidos' },
    { key: 'cart', icon: 'carrito', href: '/tienda/carrito' },
    { key: 'sell', icon: 'anadir', href: '/tienda/vender' },
  ],
};

/**
 * La sección de la barra en la que está una ruta: la de dirección más larga que la contiene. La
 * portada del pilar (la primera) solo se marca en su propia pantalla: en Ajustes o en un detalle no
 * hay ninguna marcada, en vez de marcar una que no es.
 */
export function activeLink(links: BarLink[], pathname: string): BarLink | undefined {
  const [home] = links;
  return links
    .filter(
      (link) => pathname === link.href || (link !== home && pathname.startsWith(`${link.href}/`)),
    )
    .sort((a, b) => b.href.length - a.href.length)[0];
}
