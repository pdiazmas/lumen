import type { JobAlert } from '@lumen/contracts';
import { Badge, Button, EmptyState, IconButton, ListItem } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useNeedsVerification } from '@/shell/VerifyFirst';
import { trabajoApi } from './api';
import { useQuerySummary } from './texts';
import { VerifyWork } from './VerifyWork';

/** Alertas de empleo (m-tra-alertas; TRA-13): búsquedas guardadas con sus ofertas nuevas. */
export default function Alerts() {
  const { t } = useTranslation();
  const summary = useQuerySummary();
  const { data, failed, missing, reload } = useFocusedResource(trabajoApi.alerts);
  const unverified = useNeedsVerification(missing);
  const [removing, setRemoving] = useState<JobAlert | null>(null);
  const remove = async (alert: JobAlert) => {
    await trabajoApi.deleteAlert(alert.id);
    setRemoving(null);
    await reload();
  };
  const alerts = data?.alerts ?? [];
  if (unverified) return <VerifyWork title={t('trabajo.alerts')} back="/trabajo/alertas" />;
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      header={<ScreenHeader title={t('trabajo.alerts')} leading={<BackButton />} />}
    >
      {data && !alerts.length ? (
        <EmptyState
          icon="notificacion"
          title={t('trabajo.noAlerts')}
          text={t('trabajo.noAlertsText')}
          action={<Button label={t('trabajo.seeJobs')} onPress={() => router.push('/trabajo')} />}
        />
      ) : null}
      <View>
        {alerts.map((alert) => (
          // La papelera va fuera de la fila: dentro, el lector de pantalla la leía como parte del
          // botón de abrir y no se podía borrar.
          <View key={alert.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <ListItem
                icon="buscar"
                title={summary(alert.query)}
                subtitle={t('trabajo.freshJobs', { count: alert.fresh })}
                trailing={
                  alert.fresh ? <Badge label={String(alert.fresh)} tone="success" /> : undefined
                }
                last
                onPress={() =>
                  router.push({ pathname: '/trabajo/alerta/[id]', params: { id: alert.id } })
                }
              />
            </View>
            <IconButton
              icon="papelera"
              label={t('trabajo.deleteAlert', { name: summary(alert.query) })}
              onPress={() => setRemoving(alert)}
            />
          </View>
        ))}
      </View>
      {removing ? (
        <ConfirmSheet
          title={t('trabajo.deleteAlert', { name: summary(removing.query) })}
          confirmLabel={t('trabajo.deleteAction')}
          text={t('trabajo.deleteAlertText')}
          onConfirm={() => remove(removing)}
          onClose={() => setRemoving(null)}
        />
      ) : null}
    </Screen>
  );
}
