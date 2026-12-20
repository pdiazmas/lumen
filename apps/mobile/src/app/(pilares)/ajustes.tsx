import { languages, type Language } from '@lumen/i18n';
import { IconButton, ListItem, Switch, Text, type IconName, type ThemePreference } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { usePreferences } from '@/state/preferences';

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={title}>
      <Text
        variant="bodySm"
        tone="inkMuted"
        style={{ fontFamily: 'Geist_600SemiBold', marginBottom: 8 }}
      >
        {title}
      </Text>
      {children}
    </View>
  );
}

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
export default function Ajustes() {
  const { t, i18n } = useTranslation();
  const { theme, setTheme, setLanguage, systemTextSize, setSystemTextSize } = usePreferences();
  const current = i18n.language as Language;
  return (
    <Screen
      header={
        <ScreenHeader
          title={t('settings.languageTheme')}
          leading={
            <IconButton
              icon="atras"
              label={t('common.back')}
              onPress={() => (router.canGoBack() ? router.back() : router.navigate('/inicio'))}
            />
          }
        />
      }
    >
      <Section title={t('settings.language')}>
        {languages.map((l, i) => (
          <ListItem
            key={l}
            title={t(`language.${l}`)}
            selected={current === l}
            last={i === languages.length - 1}
            onPress={() => setLanguage(l)}
          />
        ))}
      </Section>
      <Section title={t('settings.appearance')}>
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
      </Section>
      <View>
        <Text
          variant="bodySm"
          tone="inkMuted"
          style={{ fontFamily: 'Geist_600SemiBold', marginBottom: 8 }}
        >
          {t('settings.text')}
        </Text>
        <Switch
          label={t('settings.systemTextSize')}
          description={t('settings.systemTextSizeHelp')}
          value={systemTextSize}
          onChange={setSystemTextSize}
          last
        />
      </View>
    </Screen>
  );
}
