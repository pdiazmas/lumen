import { Redirect } from 'expo-router';
import { AppShell } from '@/shell/AppShell';
import { useSession } from '@/state/session';

/** Toda la app tras el acceso exige sesión: sin ella, vuelta a la bienvenida. */
export default function PillarsLayout() {
  const status = useSession((s) => s.status);
  if (status !== 'signedIn') return <Redirect href="/" />;
  return <AppShell />;
}
