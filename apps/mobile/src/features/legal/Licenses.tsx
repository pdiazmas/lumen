import { ListItem, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { LICENSES } from './openSourceLicenses';

/** Licencias del software libre que va dentro de la app, cada una con su texto. */
export default function Licenses() {
  const { t } = useTranslation();
  return (
    <Screen header={<ScreenHeader title={t('legal.licenses')} leading={<BackButton />} />}>
      <Text tone="inkMuted">
        {`${t('legal.licensesIntro')} ${t('legal.licensesCount', { count: LICENSES.length })}`}
      </Text>
      <View>
        {LICENSES.map((l, i) => (
          <ListItem
            key={l.id}
            title={l.name}
            subtitle={[l.version, l.license].filter(Boolean).join(' · ')}
            chevron
            last={i === LICENSES.length - 1}
            onPress={() => router.push({ pathname: '/legal/licencias/[id]', params: { id: l.id } })}
          />
        ))}
      </View>
    </Screen>
  );
}
