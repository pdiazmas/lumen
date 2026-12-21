import { Redirect } from 'expo-router';
import { useIncomingCalls } from '@/calls/useCall';
import { useMessagingLifecycle } from '@/messaging/state';
import { AppShell } from '@/shell/AppShell';
import { useSession } from '@/state/session';

/** Toda la app tras el acceso exige sesión y una cuenta sin congelar (NUC-25). */
export default function PillarsLayout() {
  const status = useSession((s) => s.status);
  const frozen = useSession((s) => s.account?.status === 'frozen');
  useMessagingLifecycle();
  useIncomingCalls();
  if (status !== 'signedIn') return <Redirect href="/" />;
  if (frozen) return <Redirect href="/congelada" />;
  return <AppShell />;
}
