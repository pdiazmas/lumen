import { resolveLink } from '@/links/deepLinks';

/** Cada enlace que abre la app pasa por aquí antes de navegar (TRV-17). */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  return resolveLink(path);
}
