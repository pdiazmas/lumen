import { SecurityAlert, Text } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { bancoApi } from './api';

const TIPS = ['never', 'hangUp', 'report'] as const;

/**
 * «¿Te llama LUMEN?» (BAN-31): contra las suplantaciones, la app dice si ahora mismo hay una
 * llamada del equipo de LUMEN para esta persona. El equipo la anuncia antes de marcar.
 */
export default function CallCheck() {
  const { t } = useTranslation();
  const { data, failed, reload } = useFocusedResource(bancoApi.security);
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      header={<ScreenHeader title={t('banco.security.callCheck')} leading={<BackButton />} />}
    >
      {data ? (
        data.staffCallSince ? (
          <SecurityAlert
            tone="success"
            icon="telefono"
            title={t('banco.security.callTitle')}
            text={t('banco.security.callText')}
          />
        ) : (
          <SecurityAlert
            tone="danger"
            icon="telefono"
            title={t('banco.security.noCallTitle')}
            text={t('banco.security.noCallText')}
          />
        )
      ) : null}
      {TIPS.map((tip) => (
        <Text key={tip} variant="body" tone="inkMuted">
          {t(`banco.security.tip.${tip}`)}
        </Text>
      ))}
    </Screen>
  );
}
