import { Button, EmptyState, ListItem, SecurityAlert, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { MessagingGate } from '@/features/messaging/MessagingGate';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { ErrorText } from '@/shell/ErrorText';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { activeDate, endDate, helpLocation, type DatePlan } from './datePlan';

/** Número de emergencias de la UE: funciona en toda Europa. */
const EMERGENCY = 'tel:112';

/** Si quedan mensajes para el contacto sin salir del móvil: sin conexión, aún no sabe nada. */
function useWaiting(contactId: string): boolean {
  const read = useCallback(
    async (runtime: MessagingRuntime) => (await runtime.pendingIn(contactId)).length > 0,
    [contactId],
  );
  return useMessagingData(read) ?? false;
}

function InProgress({ runtime, plan }: { runtime: MessagingRuntime; plan: DatePlan }) {
  const { t } = useTranslation();
  const when = useFormatDate({ weekday: 'long', hour: '2-digit', minute: '2-digit' });
  const hour = useFormatDate({ hour: '2-digit', minute: '2-digit' });
  const [helped, setHelped] = useState(false);
  const [where, setWhere] = useState<'Sent' | 'Failed' | null>(null);
  const waiting = useWaiting(plan.contactId);
  const { matchName: name, contactName: contact } = plan;
  const tell = (text: string) => runtime.sendText(plan.contactId, 'social', text);
  /** La ubicación tarda: va en otro mensaje, detrás de la petición de ayuda. */
  const locate = useAction(async () => {
    setWhere(null);
    const map = await helpLocation().catch(() => null);
    if (map) await tell(t('citas.helpMessageMap', { map }));
    setWhere(map ? 'Sent' : 'Failed');
  });
  const help = useAction(async () => {
    await tell(t('citas.helpMessage', { name, place: plan.place }));
    setHelped(true);
    void locate.run();
  });
  const end = useAction(async (text: string | null) => {
    await endDate(runtime, plan, text);
    router.replace('/citas');
  });
  const whereText = locate.busy
    ? t('citas.whereSearching')
    : locate.error
      ? t('citas.whereFailed')
      : where && !waiting
        ? t(`citas.where${where}`)
        : null;
  return (
    <View style={{ gap: space[4] }}>
      {waiting && !helped ? (
        <SecurityAlert
          title={t('citas.dateNotShared', { contact })}
          text={t('citas.dateNotSharedText')}
        />
      ) : null}
      {waiting ? null : (
        <SecurityAlert
          tone="success"
          title={t('citas.dateShared', { contact })}
          text={t('citas.dateSummary', { name, place: plan.place, when: when(plan.startsAt) })}
        />
      )}
      {plan.checkAt ? (
        <ListItem title={t('citas.dateCheckAt', { time: hour(plan.checkAt) })} last />
      ) : null}
      {plan.checkDenied ? (
        <SecurityAlert
          title={t('citas.dateCheck')}
          text={t('citas.dateNoCheck')}
          actions={
            <Button
              label={t('citas.dateNoCheckOpen')}
              variant="secondary"
              small
              onPress={() => void Linking.openSettings()}
            />
          }
        />
      ) : null}
      {helped ? (
        <SecurityAlert
          tone="danger"
          title={t(waiting ? 'citas.helpNotSent' : 'citas.helpSent', { contact })}
          text={t(waiting ? 'citas.helpNotSentText' : 'citas.helpCall')}
        />
      ) : null}
      {whereText ? (
        <Text variant="bodySm" tone="inkMuted" accessibilityLiveRegion="polite">
          {whereText}
        </Text>
      ) : null}
      {help.error ? <ErrorText>{help.error}</ErrorText> : null}
      <Button
        label={t('citas.needHelp')}
        variant="danger"
        block
        loading={help.busy}
        onPress={() => void help.run()}
      />
      {/* Siempre a mano, no solo después de avisar: no depende de la conexión ni del contacto. */}
      <Button
        label={t('citas.call112')}
        variant="solid"
        icon="telefono"
        block
        onPress={() => void Linking.openURL(EMERGENCY)}
      />
      <Button
        label={t('citas.dateEnd')}
        variant="secondary"
        block
        loading={end.busy}
        onPress={() => void end.run(t('citas.dateEndMessage', { name }))}
      />
      {end.error ? (
        <>
          <ErrorText>{end.error}</ErrorText>
          <Button
            label={t('citas.dateEndSilent')}
            variant="ghost"
            centered
            onPress={() => void end.run(null)}
          />
        </>
      ) : null}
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
