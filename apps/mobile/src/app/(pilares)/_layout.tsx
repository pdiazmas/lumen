import { Redirect, type ErrorBoundaryProps } from 'expo-router';
import { useIncomingCalls } from '@/calls/useCall';
import { useMessagingLifecycle } from '@/messaging/state';
import { AppShell } from '@/shell/AppShell';
import { CrashScreen } from '@/shell/CrashScreen';
import { useSession } from '@/state/session';

/** Si una pantalla falla al pintarse, se dice y se puede repetir. */
export const ErrorBoundary = (props: ErrorBoundaryProps) => <CrashScreen {...props} />;

/**
 * Toda la app tras el acceso exige sesión, haber acabado el alta (NUC-02) y una cuenta sin congelar
 * (NUC-25).
 */
export default function PillarsLayout() {
  const status = useSession((s) => s.status);
  const frozen = useSession((s) => s.account?.status === 'frozen');
  const unnamed = useSession((s) => s.account !== null && s.account.username === null);
  useMessagingLifecycle();
  useIncomingCalls();
  if (status !== 'signedIn') return <Redirect href="/" />;
  if (frozen) return <Redirect href="/congelada" />;
  if (unnamed) return <Redirect href="/usuario" />;
  return <AppShell />;
}
