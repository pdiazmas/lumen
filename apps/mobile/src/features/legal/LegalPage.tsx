import { SecurityAlert, Text, space } from '@lumen/ui';
import { Redirect, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { isLegalDocument } from './documents';

interface Section {
  heading: string;
  text: string;
}

/** Un documento legal, por apartados. */
export default function LegalPage() {
  const { t } = useTranslation();
  const { doc } = useLocalSearchParams<{ doc: string }>();
  if (!isLegalDocument(doc)) return <Redirect href="/legal" />;
  const sections = t(`legal.doc.${doc}.sections`, { returnObjects: true }) as Section[];
  return (
    <Screen header={<ScreenHeader title={t(`legal.doc.${doc}.title`)} leading={<BackButton />} />}>
      <SecurityAlert tone="info" title={t('legal.draftTitle')} text={t('legal.draft')} />
      <Text variant="bodySm" tone="inkMuted">
        {t('legal.version')}
      </Text>
      {sections.map((s) => (
        <View key={s.heading} style={{ gap: space[1] }}>
          <Text variant="titleSm" accessibilityRole="header">
            {s.heading}
          </Text>
          <Text>{s.text}</Text>
        </View>
      ))}
    </Screen>
  );
}
