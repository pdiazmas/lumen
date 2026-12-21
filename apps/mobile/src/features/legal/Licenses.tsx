import { ListItem, Text } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { LICENSES } from './documents';

/** Licencias del software libre que va dentro de la app. */
export default function Licenses() {
  const { t } = useTranslation();
  return (
    <Screen header={<ScreenHeader title={t('legal.licenses')} leading={<BackButton />} />}>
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
