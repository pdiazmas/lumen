import { Button, Logo, Text } from '@lumen/ui';
import { Redirect, router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { pillarList } from '@/pillars/names';
import { HeroScreen } from '@/shell/HeroScreen';
import { useSession } from '@/state/session';

/** Bienvenida (diseño «Main» de PANTALLAS.md). Con sesión abierta, va directa a Inicio. */
export default function Welcome() {
  const { t } = useTranslation();
  const status = useSession((s) => s.status);
  if (status === 'signedIn') return <Redirect href="/inicio" />;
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
      <Logo height={44} />
      <Text variant="displayXl" accessibilityRole="header">
        {t('app.tagline')}
      </Text>
      <Text tone="inkMuted">{t('app.pitch', { pillars: pillarList(t) })}</Text>
    </HeroScreen>
  );
}
