import type { NavItem } from './Sidebar';

/** Lo de la cuenta: en la barra lateral de ordenador y, en el móvil, en el menú en órbita. */
export const ACCOUNT_LINKS = [
  { key: 'mensajes', icon: 'chat', href: '/mensajes' },
  { key: 'notificaciones', icon: 'notificacion', href: '/notificaciones' },
  { key: 'buscar', icon: 'buscar', href: '/buscar' },
  { key: 'ajustes', icon: 'ajustes', href: '/ajustes' },
] as const satisfies { key: string; icon: NavItem['icon']; href: string }[];
