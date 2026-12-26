import { useTheme } from '@lumen/ui';
import {
  Redirect,
  Stack,
  usePathname,
  useUnstableGlobalHref,
  type ErrorBoundaryProps,
} from 'expo-router';
import { useEffect } from 'react';
import { useIncomingCalls } from '@/calls/useCall';
import { useFinishSignupFirst, useRememberLink } from '@/links/pendingLink';
import { useMessagingLifecycle } from '@/messaging/state';
import { AppShell } from '@/shell/AppShell';
import { scheduleComeBack } from '@/shell/comeBack';
import { CrashScreen } from '@/shell/CrashScreen';
import { limitedHome, openWhenLimited } from '@/state/limits';
import { useSession } from '@/state/session';

/** Inicio queda siempre debajo: también al abrir un enlace, «atrás» lleva a él y no fuera de la app. */
export const unstable_settings = { anchor: 'inicio' };

/** Si falla el armazón, se dice y se puede repetir; cada pantalla tiene además su propio límite. */
export const ErrorBoundary = (props: ErrorBoundaryProps) => <CrashScreen {...props} />;

/** Las pocas pantallas que siguen abiertas en una cuenta limitada, sin las barras de la app. */
function LimitedStack() {
  const { colors } = useTheme();
  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.surface0 } }}
    />
  );
}

/**
 * Toda la app tras el acceso exige sesión, haber acabado el alta (NUC-02) y una cuenta sin congelar
 * (NUC-25) ni cerrar. Si falta algo, solo quedan la ayuda, las reclamaciones y los datos propios.
 */
export default function PillarsLayout() {
  const status = useSession((s) => s.status);
  const account = useSession((s) => s.account);
  const path = usePathname();
  const home = limitedHome(account);
  // Con sus parámetros: el enlace de una llamada dice en ellos con quién es.
  const href = useUnstableGlobalHref();
  useRememberLink(href);
  useFinishSignupFirst(status === 'signedIn' && !home, href);
  useMessagingLifecycle();
  useIncomingCalls();
  // A quien no puede usar la app no se le recuerda que vuelva. Lo demás programado sigue: la cita.
  useEffect(() => {
    if (home) void scheduleComeBack([], false).catch(() => undefined);
  }, [home]);
  if (status !== 'signedIn') return <Redirect href="/" />;
  if (!home) return <AppShell />;
  return openWhenLimited(account, path) ? <LimitedStack /> : <Redirect href={home} />;
}
