import { Button, Logo, StatusText, Text } from '@lumen/ui';
import { Redirect, router, useLocalSearchParams, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { authApi } from '@/api/identity';
import { usePendingLink } from '@/links/pendingLink';
import { pillarList } from '@/pillars/names';
import { HeroScreen } from '@/shell/HeroScreen';
import { resumeAt } from '@/state/onboarding';
import { useSession } from '@/state/session';

/** Con sesión abierta, sigue el alta donde se quedó o va a Inicio. */
function Resume() {
  const [to, setTo] = useState<Href | null>(null);
  useEffect(() => {
    void resumeAt().then(setTo);
  }, []);
  return to ? <Redirect href={to} /> : null;
}

/** Bienvenida (diseño «Main» de PANTALLAS.md). Con sesión abierta, va directa a Inicio. */
export default function Welcome() {
  const { t } = useTranslation();
  const status = useSession((s) => s.status);
  const expelled = useSession((s) => s.expelled);
  const linked = usePendingLink((s) => s.path !== null);
  const { baja } = useLocalSearchParams<{ baja?: string }>();
  useEffect(() => {
    if (status === 'signedOut') void authApi.wake();
  }, [status]);
  if (status === 'signedIn') return <Resume />;
  return (
    <HeroScreen
      actions={
        <>
          <Button
            label={t('welcome.createAccount')}
            block
            onPress={() => router.push('/registro')}
          />
          <Button
            label={t('welcome.haveAccount')}
            variant="secondary"
            block
            onPress={() => router.push('/entrar')}
          />
          <Text variant="caption" tone="inkMuted" align="center">
            {t('app.adultsOnly')}
          </Text>
        </>
      }
    >
      <StatusText
        variant="bodySm"
        tone="inkMuted"
        message={
          baja
            ? t('privacy.deleted')
            : expelled
              ? t('auth.sessionClosed')
              : linked
                ? t('welcome.linkWaiting')
                : null
        }
      />
      <Logo height={44} />
      <Text variant="displayXl" accessibilityRole="header">
        {t('app.tagline')}
      </Text>
      <Text tone="inkMuted">{t('app.pitch', { pillars: pillarList(t) })}</Text>
    </HeroScreen>
  );
}
