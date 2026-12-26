import { SecurityAlert, Text } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useSecurity } from './useSecurity';

const TIPS = ['never', 'hangUp', 'report'] as const;

/**
 * «¿Te llama LUMEN?» (BAN-31): contra las suplantaciones, la app dice si ahora mismo hay una
 * llamada del equipo de LUMEN para esta persona. El equipo la anuncia antes de marcar.
 */
export default function CallCheck() {
  const { t } = useTranslation();
  const { calling, failed, reload } = useSecurity();
  return (
    <Screen
      onRefresh={reload}
      header={<ScreenHeader title={t('banco.security.callCheck')} leading={<BackButton />} />}
    >
      {calling === true ? (
        <SecurityAlert
          tone="success"
          icon="telefono"
          title={t('banco.security.callTitle')}
          text={t('banco.security.callText')}
        />
      ) : calling === false ? (
        <SecurityAlert
          tone="danger"
          icon="telefono"
          title={t('banco.security.noCallTitle')}
          text={t('banco.security.noCallText')}
        />
      ) : failed ? (
        <SecurityAlert
          tone="warning"
          icon="sin-conexion"
          title={t('banco.security.unknownTitle')}
          text={t('banco.security.unknownText')}
        />
      ) : (
        <SecurityAlert
          tone="info"
          icon="telefono"
          title={t('banco.security.checking')}
          text={t('banco.security.checkingText')}
        />
      )}
      {TIPS.map((tip) => (
        <Text key={tip} variant="body" tone="inkMuted">
          {t(`banco.security.tip.${tip}`)}
        </Text>
      ))}
    </Screen>
  );
}
