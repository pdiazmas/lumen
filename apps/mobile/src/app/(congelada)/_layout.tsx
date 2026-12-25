import { useTheme } from '@lumen/ui';
import { Redirect, Stack } from 'expo-router';
import { useSession } from '@/state/session';

export { CrashScreen as ErrorBoundary } from '@/shell/CrashScreen';

/** Pantallas de una cuenta congelada: con sesión, pero fuera de los pilares (NUC-25). */
export default function FrozenLayout() {
  const { colors } = useTheme();
  const status = useSession((s) => s.status);
  if (status !== 'signedIn') return <Redirect href="/" />;
  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.surface0 } }}
    />
  );
}
