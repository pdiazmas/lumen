import {
  MODE_CHOICES,
  MODE_OPTIONS,
  type ModeKey,
  type ModeSettings,
  type UpdateModeRequest,
} from '@lumen/contracts';
import { ListItem, ModeSwitcher, StatusText, Switch, type IconName } from '@lumen/ui';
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
const ICONS: Record<Choice, IconName> = {
  visibility: 'perfil',
  messages: 'chat',
  location: 'ubicacion',
};

/**
 * Lo que se puede elegir ahora. La ubicación de Citas se comparte desde Citas, que la pide al
 * móvil: aquí solo se puede dejar de compartir.
 */
const optionsOf = (settings: ModeSettings, key: Choice): readonly string[] =>
  key === 'location' && settings.location === 'nobody' ? [] : MODE_OPTIONS[settings.mode][key];

/** Que nadie escriba en Citas también calla a los próximos matches: se dice al elegirlo. */
const valueKey = (mode: ModeKey, key: Choice, value: string) =>
  `modes.value.${mode === 'dating' && key === 'messages' && value === 'nobody' ? 'nobodyDating' : value}`;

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

  const {
    run: update,
    error,
    busy,
  } = useAction(async (change: UpdateModeRequest) => {
    setEditing(null);
    // También si falla: sin respuesta, el cambio puede haberse guardado.
    await privacyApi.updateMode(active, change).finally(reload);
  });

  return (
    <Screen
      failed={failed && !data}
      loading={!data && !failed}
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
            description={t(settings.enabled ? `modes.${active}Sub` : `modes.off.${active}`)}
            value={settings.enabled}
            disabled={busy}
            onChange={(enabled) => void update({ enabled })}
            last
          />
          <ListSection title={t('modes.whoSees')}>
            {MODE_CHOICES[active].map((key, i, all) => (
              <ListItem
                key={key}
                icon={ICONS[key]}
                title={t(`modes.${key}`)}
                subtitle={t(valueKey(settings.mode, key, settings[key]))}
                chevron={optionsOf(settings, key).length > 1}
                last={i === all.length - 1}
                onPress={optionsOf(settings, key).length > 1 ? () => setEditing(key) : undefined}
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
          label={(option) => t(valueKey(active, editing, option))}
          onSelect={(option) =>
            option === settings[editing] ? setEditing(null) : void update({ [editing]: option })
          }
          onClose={() => setEditing(null)}
        />
      ) : null}
    </Screen>
  );
}
