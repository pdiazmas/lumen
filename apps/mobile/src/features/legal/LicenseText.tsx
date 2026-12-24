import { EmptyState, Text } from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { findLicense } from './openSourceLicenses';

/** Texto completo de una licencia, con su aviso de copyright tal como viene en el paquete. */
export default function LicenseText() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const license = findLicense(id);
  return (
    <Screen
      header={
        <ScreenHeader
          title={license ? t('legal.licenseOf', { name: license.name }) : t('legal.licenses')}
          leading={<BackButton />}
        />
      }
    >
      {license ? (
        <>
          <Text tone="inkMuted">
            {[license.version, license.license].filter(Boolean).join(' · ')}
          </Text>
          <Text variant="mono" selectable>
            {license.text}
          </Text>
        </>
      ) : (
        <EmptyState icon="documento" title={t('errors.notFound')} />
      )}
    </Screen>
  );
}
