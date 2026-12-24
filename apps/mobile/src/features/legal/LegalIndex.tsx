import { ListItem, Text } from '@lumen/ui';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { LEGAL_DOCUMENTS, legalTitleKey } from './documents';

/** Información legal (m-trv-legal, TRV-16). Pública: también se abre sin cuenta y en la web. */
export default function LegalIndex() {
  const { t } = useTranslation();
  return (
    <Screen header={<ScreenHeader title={t('legal.title')} leading={<BackButton />} />}>
      <ListSection title={t('legal.documents')}>
        {LEGAL_DOCUMENTS.map((doc, i) => (
          <ListItem
            key={doc}
            icon="documento"
            title={t(legalTitleKey(doc))}
            subtitle={doc === 'terminos' ? t('legal.version') : undefined}
            chevron
            last={i === LEGAL_DOCUMENTS.length - 1}
            onPress={() => router.push({ pathname: '/legal/[doc]', params: { doc } })}
          />
        ))}
      </ListSection>
      <ListSection title={t('legal.report')}>
        <ListItem
          icon="escudo-alerta"
          title={t('legal.notice.title')}
          subtitle={t('legal.notice.sub')}
          chevron
          last
          onPress={() => router.push('/legal/aviso')}
        />
      </ListSection>
      <ListSection title={t('legal.about')}>
        <ListItem
          icon="ajustes"
          title={t('legal.appVersion')}
          trailing={
            <Text variant="bodySm" tone="inkMuted">
              {Constants.expoConfig?.version ?? ''}
            </Text>
          }
        />
        <ListItem
          icon="enlace"
          title={t('legal.licenses')}
          chevron
          last
          onPress={() => router.push('/legal/licencias')}
        />
      </ListSection>
    </Screen>
  );
}
