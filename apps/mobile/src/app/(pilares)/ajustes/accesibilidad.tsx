import { ListItem, Switch } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { usePreferences, type Accessibility } from '@/state/preferences';

type Option = { key: keyof Accessibility; help?: boolean };

const SEE: Option[] = [
  { key: 'highContrast' },
  { key: 'reduceMotion', help: true },
  { key: 'boldText' },
];
const HEAR: Option[] = [{ key: 'captions' }, { key: 'autoTranscribe' }];

/**
 * Accesibilidad (m-trv-accesibilidad, TRV-10). Solo están las opciones que ya hacen algo: las
 * descripciones de imágenes y la confirmación de pagos llegarán con sus funciones (D-106).
 */
export default function Accesibilidad() {
  const { t } = useTranslation();
  const { accessibility, setAccessibility, systemTextSize } = usePreferences();
  const switches = (options: Option[], closesSection = true) =>
    options.map(({ key, help }, i) => (
      <Switch
        key={key}
        label={t(`accessibility.${key}`)}
        description={help ? t(`accessibility.${key}Help`) : undefined}
        value={accessibility[key]}
        onChange={(v) => setAccessibility(key, v)}
        last={closesSection && i === options.length - 1}
      />
    ));
  return (
    <Screen header={<ScreenHeader title={t('accessibility.title')} leading={<BackButton />} />}>
      <ListSection title={t('accessibility.see')}>
        {switches(SEE, false)}
        <ListItem
          icon="ver"
          title={t('accessibility.textSize')}
          subtitle={systemTextSize ? t('settings.system') : t('accessibility.textSizeFixed')}
          chevron
          last
          onPress={() => router.push('/ajustes/idioma')}
        />
      </ListSection>
      <ListSection title={t('accessibility.hear')}>{switches(HEAR)}</ListSection>
    </Screen>
  );
}
