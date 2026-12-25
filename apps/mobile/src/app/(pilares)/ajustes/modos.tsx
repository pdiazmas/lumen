import {
  MODE_OPTIONS,
  type ModeKey,
  type ModeSettings,
  type UpdateModeRequest,
} from '@lumen/contracts';
import { ListItem, ModeSwitcher, StatusText, Switch, Text } from '@lumen/ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { privacyApi } from '@/api/privacy';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { CrossingConsents } from '@/features/privacy/CrossingConsents';
import { OptionSheet } from '@/features/privacy/OptionSheet';
import { rememberModes } from '@/messaging/modeRules';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { compiledModes } from '@/pillars/registry';

type Choice = keyof (typeof MODE_OPTIONS)[ModeKey];
const CHOICES: { key: Choice; icon: 'perfil' | 'chat' | 'ubicacion' }[] = [
  { key: 'visibility', icon: 'perfil' },
  { key: 'messages', icon: 'chat' },
  { key: 'location', icon: 'ubicacion' },
];

/** Modos y privacidad (m-nuc-privacidad-modos, NUC-09, NUC-10): qué ve cada modo y qué se cruza. */
export default function ModosPrivacidad() {
  const { t } = useTranslation();
  const load = useCallback(async () => {
    const modes = await privacyApi.modes();
    rememberModes(modes);
    return modes;
  }, []);
  const { data, failed, reload } = useResource<ModeSettings[]>(load);
  const [active, setActive] = useState<ModeKey>('social');
  const [editing, setEditing] = useState<Choice | null>(null);
  const settings = data?.find((m) => m.mode === active);
  const modeName = t(`modes.${active}`);

  const { run: update, error } = useAction(async (change: UpdateModeRequest) => {
    setEditing(null);
    await privacyApi.updateMode(active, change);
    await reload();
  });

  return (
    <Screen
      failed={failed && !data}
      onRefresh={reload}
      header={<ScreenHeader title={t('modes.privacyTitle')} leading={<BackButton />} />}
    >
      <ModeSwitcher
        modes={compiledModes().map((key) => ({ key, label: t(`modes.${key}`) }))}
        active={active}
        onChange={(key) => setActive(key as ModeKey)}
        note={t('modes.viewing', { mode: modeName })}
      />
      {settings ? (
        <View style={{ gap: 24 }}>
          <Switch
            label={t('modes.enabled')}
            description={t(`modes.${active}Sub`)}
            value={settings.enabled}
            onChange={(enabled) => void update({ enabled })}
            last
          />
          <ListSection title={t('modes.whoSees')}>
            {CHOICES.map(({ key, icon }, i) => (
              <ListItem
                key={key}
                icon={icon}
                title={t(`modes.${key}`)}
                trailing={<Text tone="inkMuted">{t(`modes.value.${settings[key]}`)}</Text>}
                chevron={MODE_OPTIONS[active][key].length > 1}
                last={i === CHOICES.length - 1}
                onPress={MODE_OPTIONS[active][key].length > 1 ? () => setEditing(key) : undefined}
              />
            ))}
          </ListSection>
        </View>
      ) : null}
      <StatusText variant="bodySm" message={error} />
      <CrossingConsents />
      {settings && editing ? (
        <OptionSheet
          title={t(`modes.${editing}`)}
          options={MODE_OPTIONS[active][editing]}
          value={settings[editing]}
          label={(option) => t(`modes.value.${option}`)}
          onSelect={(option) => void update({ [editing]: option })}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </Screen>
  );
}
