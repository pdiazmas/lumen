import { Button, ListItem, Text } from '@lumen/ui';
import { Linking } from 'react-native';
import { useTranslation } from 'react-i18next';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { LICENSES, SOURCE_URL } from './documents';

/** Licencias de software libre y enlace al código fuente de LUMEN. */
export default function Licenses() {
  const { t } = useTranslation();
  return (
    <Screen
      header={<ScreenHeader title={t('legal.licenses')} leading={<BackButton />} />}
      footer={
        <Button
          label={t('legal.source')}
          variant="secondary"
          block
          onPress={() => void Linking.openURL(SOURCE_URL)}
        />
      }
    >
      <Text tone="inkMuted">{t('legal.licensesIntro')}</Text>
      <ListSection title={t('legal.licenses')}>
        {LICENSES.map((l, i) => (
          <ListItem
            key={l.name}
            title={l.name}
            subtitle={l.license}
            last={i === LICENSES.length - 1}
          />
        ))}
      </ListSection>
    </Screen>
  );
}
