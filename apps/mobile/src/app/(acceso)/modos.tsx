import { MODE_DEFAULTS, MODES, type ModeKey } from '@lumen/contracts';
import { Button, SecurityAlert, Switch, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { privacyApi } from '@/api/privacy';
import { useAction } from '@/api/useAction';
import { ONBOARDING_STEPS } from '@/features/access/onboarding';
import { compiledModes } from '@/pillars/registry';
import { AuthScreen } from '@/shell/AuthScreen';

const initial = Object.fromEntries(MODES.map((m) => [m, MODE_DEFAULTS[m].enabled])) as Record<
  ModeKey,
  boolean
>;

/** Activa tus modos (m-nuc-modos, NUC-09): cada modo es un perfil separado. */
export default function Modos() {
  const { t } = useTranslation();
  const modes = compiledModes();
  const [enabled, setEnabled] = useState(initial);
  const { run, busy, error } = useAction(async () => {
    await Promise.all(modes.map((mode) => privacyApi.updateMode(mode, { enabled: enabled[mode] })));
    router.replace('/consentimientos');
  });

  return (
    <AuthScreen
      root
      title={t('modes.title')}
      step={{ current: 3, total: ONBOARDING_STEPS }}
      footer={<Button label={t('modes.enter')} block loading={busy} onPress={() => void run()} />}
    >
      <Text tone="inkMuted">{t('modes.intro')}</Text>
      <View>
        {modes.map((mode, i) => (
          <Switch
            key={mode}
            label={t(`modes.${mode}`)}
            description={t(`modes.${mode}Sub`)}
            value={enabled[mode]}
            onChange={(value) => setEnabled((s) => ({ ...s, [mode]: value }))}
            last={i === modes.length - 1}
          />
        ))}
      </View>
      <SecurityAlert
        tone="info"
        icon="candado"
        title={t('modes.compartments')}
        text={t('modes.compartmentsText')}
      />
      {error ? (
        <Text variant="bodySm" tone="danger">
          {error}
        </Text>
      ) : null}
    </AuthScreen>
  );
}
