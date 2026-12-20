import { Button, ListItem, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { StepDots } from '@/features/kyc/StepDots';
import { compiledPillars, PILLAR_ICONS } from '@/pillars/registry';
import { AuthScreen } from '@/shell/AuthScreen';

/** Bienvenida (m-nuc-pilares, NUC-15): presenta los pilares de esta versión antes de activar los modos. */
export default function Pilares() {
  const { t } = useTranslation();
  const pillars = compiledPillars();
  return (
    <AuthScreen
      root
      title={t('onboarding.title')}
      footer={
        <Button label={t('common.continue')} block onPress={() => router.replace('/modos')} />
      }
    >
      <StepDots current={1} total={3} />
      <Text tone="inkMuted">{t('onboarding.intro')}</Text>
      <View>
        {pillars.map((p, i) => (
          <ListItem
            key={p}
            icon={PILLAR_ICONS[p]}
            title={t(`nav.${p}`)}
            subtitle={t(`onboarding.${p}`)}
            last={i === pillars.length - 1}
          />
        ))}
      </View>
    </AuthScreen>
  );
}
