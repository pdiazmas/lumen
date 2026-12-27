import { Redirect, usePathname, type Href } from 'expo-router';
import { resolveLink } from './deepLinks';

/** Enlaces cortos en la web (lumen.app/u/…, /p/…): llevan a su pantalla de la app. */
export default function ShortLink() {
  return <Redirect href={resolveLink(usePathname()) as Href} withAnchor />;
}
