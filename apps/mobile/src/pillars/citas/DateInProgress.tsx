import { Button, EmptyState, ListItem, SecurityAlert, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { MessagingGate } from '@/features/messaging/MessagingGate';
import type { MessagingRuntime } from '@/messaging/runtime';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { activeDate, endDate, helpLocation, type DatePlan } from './dateSafety';

/** Número de emergencias de la UE: funciona en toda Europa. */
const EMERGENCY = 'tel:112';

function InProgress({ runtime, plan }: { runtime: MessagingRuntime; plan: DatePlan }) {
  const { t } = useTranslation();
  const when = useFormatDate({ weekday: 'long', hour: '2-digit', minute: '2-digit' });
  const hour = useFormatDate({ hour: '2-digit', minute: '2-digit' });
  const [helped, setHelped] = useState(false);
  const { matchName: name, contactName: contact } = plan;
  const help = useAction(async () => {
    const map = await helpLocation().catch(() => null);
    const text = map
      ? t('citas.helpMessageMap', { name, map })
      : t('citas.helpMessage', { name, place: plan.place });
    await runtime.sendText(plan.contactId, 'social', text);
    setHelped(true);
  });
  const end = useAction(async () => {
    await endDate(runtime, plan, t('citas.dateEndMessage', { name }));
    router.replace('/citas');
  });
  return (
    <View style={{ gap: space[4] }}>
      <SecurityAlert
        tone="success"
        title={t('citas.dateShared', { contact })}
        text={t('citas.dateSummary', { name, place: plan.place, when: when(plan.startsAt) })}
      />
      {plan.checkAt ? (
        <ListItem title={t('citas.dateCheckAt', { time: hour(plan.checkAt) })} last />
      ) : null}
      {helped ? (
        <SecurityAlert
          tone="danger"
          title={t('citas.helpSent', { contact })}
          text={t('citas.helpCall')}
          actions={
            <Button
              label={t('citas.call112')}
              variant="solid"
              small
              onPress={() => void Linking.openURL(EMERGENCY)}
            />
          }
        />
      ) : null}
      {(help.error ?? end.error) ? <Text tone="danger">{help.error ?? end.error}</Text> : null}
      <Button
        label={t('citas.needHelp')}
        variant="danger"
        block
        loading={help.busy}
        onPress={() => void help.run()}
      />
      <Button
        label={t('citas.dateEnd')}
        variant="secondary"
        block
        loading={end.busy}
        onPress={() => void end.run()}
      />
    </View>
  );
}

const loadPlan = async () => ({ plan: await activeDate() });

/** Cita en curso (m-cit-sos, CIT-23): pedir ayuda al contacto con la ubicación o terminar la cita. */
export default function DateInProgress() {
  const { t } = useTranslation();
  const { data } = useFocusedResource(loadPlan);
  const plan = data?.plan;
  return (
    <Screen header={<ScreenHeader title={t('citas.dateInProgress')} leading={<BackButton />} />}>
      {plan ? (
        <MessagingGate>{(runtime) => <InProgress runtime={runtime} plan={plan} />}</MessagingGate>
      ) : null}
      {data && !plan ? <EmptyState icon="citas" title={t('citas.noDate')} /> : null}
    </Screen>
  );
}
