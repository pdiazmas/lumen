import { useTheme } from '@lumen/ui';
import { Redirect, Stack, usePathname } from 'expo-router';
import { limitedHome } from '@/state/limits';
import { useSession } from '@/state/session';

export { CrashScreen as ErrorBoundary } from '@/shell/CrashScreen';

/** Pantallas de una cuenta congelada o cerrada: con sesión, pero fuera de los pilares (NUC-25). */
export default function FrozenLayout() {
  const { colors } = useTheme();
  const status = useSession((s) => s.status);
  const account = useSession((s) => s.account);
  const path = usePathname();
  const home = limitedHome(account);
  if (status !== 'signedIn') return <Redirect href="/" />;
  // Decirle «tu cuenta está congelada» a quien no la tiene así solo serviría para asustar.
  const open = path === home || (path === '/reactivar' && !!account?.frozenAt);
  if (account && !open) return <Redirect href="/inicio" />;
  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.surface0 } }}
    />
  );
}
