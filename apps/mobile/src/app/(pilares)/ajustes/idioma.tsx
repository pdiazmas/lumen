import { languages, type Language } from '@lumen/i18n';
import { ListItem, Switch, type IconName, type ThemePreference } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { usePreferences } from '@/state/preferences';

const THEMES: {
  key: ThemePreference;
  icon: IconName;
  label: 'settings.dark' | 'settings.light' | 'settings.system';
}[] = [
  { key: 'dark', icon: 'luna', label: 'settings.dark' },
  { key: 'light', icon: 'ver', label: 'settings.light' },
  { key: 'system', icon: 'ajustes', label: 'settings.system' },
];

/** Idioma y apariencia (diseño m-nuc-idioma-tema): temas oscuro y claro, y los tres idiomas (NFR-14). */
export default function IdiomaApariencia() {
  const { t, i18n } = useTranslation();
  const {
    theme,
    setTheme,
    setLanguage,
    systemTextSize,
    setSystemTextSize,
    dataSaver,
    setDataSaver,
  } = usePreferences();
  const current = i18n.language as Language;
  return (
    <Screen header={<ScreenHeader title={t('settings.languageTheme')} leading={<BackButton />} />}>
      <ListSection radiogroup title={t('settings.language')}>
        {languages.map((l, i) => (
          <ListItem
            key={l}
            title={t(`language.${l}`)}
            selected={current === l}
            last={i === languages.length - 1}
            onPress={() => setLanguage(l)}
          />
        ))}
      </ListSection>
      <ListSection radiogroup title={t('settings.appearance')}>
        {THEMES.map((th, i) => (
          <ListItem
            key={th.key}
            icon={th.icon}
            title={t(th.label)}
            selected={theme === th.key}
            last={i === THEMES.length - 1}
            onPress={() => setTheme(th.key)}
          />
        ))}
      </ListSection>
      <ListSection title={t('settings.text')}>
        <Switch
          label={t('settings.systemTextSize')}
          description={t('settings.systemTextSizeHelp')}
          value={systemTextSize}
          onChange={setSystemTextSize}
          last
        />
      </ListSection>
      <ListSection title={t('settings.data')}>
        <Switch
          label={t('settings.dataSaver')}
          description={t('settings.dataSaverHelp')}
          value={dataSaver}
          onChange={setDataSaver}
          last
        />
      </ListSection>
    </Screen>
  );
}
