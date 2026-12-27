import { redirectSystemPath } from '@/app/+native-intent';
import { resolveLink } from '@/links/deepLinks';
import { usePendingLink } from '@/links/pendingLink';
import { useSession } from '@/state/session';
import { renderRouter, screen } from '@/testing/render';
import { mockServer, routes, signedIn } from '@/testing/router';

test('los enlaces del sistema pasan por el veto de los pagos (TRV-17)', () => {
  expect(redirectSystemPath({ path: 'lumen://banco/importe', initial: true })).toBe('/inicio');
  expect(redirectSystemPath({ path: 'https://lumen.app/u/marta', initial: false })).toBe(
    '/social/perfil/marta',
  );
});

test('un enlace no puede decir que tu cuenta está cerrada (SEG-12)', () => {
  expect(resolveLink('lumen://cerrada')).toBe('/inicio');
});

test('un enlace a un pilar que no está en el binario abre Inicio', () => {
  process.env.EXPO_PUBLIC_LUMEN_PILLARS = 'citas';
  try {
    expect(resolveLink('/u/marta')).toBe('/inicio');
  } finally {
    delete process.env.EXPO_PUBLIC_LUMEN_PILLARS;
  }
});

test('en la web, /u/<usuario> abre su perfil', async () => {
  signedIn();
  mockServer({});
  await renderRouter(
    { ...routes(), 'u/[usuario]': require('@/app/u/[usuario]').default },
    { initialUrl: '/u/laiagiro' },
  );
  expect(screen).toHavePathname('/social/perfil/laiagiro');
});

test('un enlace pendiente no pasa a la cuenta siguiente', async () => {
  signedIn();
  usePendingLink.setState({ path: '/social/perfil/laiagiro' });
  await useSession.getState().signOut();
  expect(usePendingLink.getState().path).toBeNull();
});
