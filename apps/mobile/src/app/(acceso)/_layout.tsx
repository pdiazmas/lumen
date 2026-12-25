import { useTheme } from '@lumen/ui';
import { Stack } from 'expo-router';

export { CrashScreen as ErrorBoundary } from '@/shell/CrashScreen';

export default function AccessLayout() {
  const { colors } = useTheme();
  return (
    <Stack
      screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.surface0 } }}
    />
  );
}
