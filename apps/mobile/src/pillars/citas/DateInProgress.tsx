import { Button, EmptyState, ListItem, SecurityAlert, space, StatusText } from '@lumen/ui';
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
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import {
  activeDate,
  DATE_FORMAT,
  endDate,
  datePhase,
  helpLocation,
  type DatePlan,
} from './datePlan';

/** Número de emergencias de la UE: funciona en toda Europa. */
const EMERGENCY = 'tel:112';

/** Si quedan mensajes para el contacto sin salir del móvil: sin conexión, aún no sabe nada. */
function useWaiting(contactId: string): boolean {
  const read = useCallback(
    async (runtime: MessagingRuntime) => (await runtime.pendingIn(contactId, 'social')).length > 0,
    [contactId],
  );
  return useMessagingData(read) ?? false;
}

function InProgress({ runtime, plan }: { runtime: MessagingRuntime; plan: DatePlan }) {
  const { t } = useTranslation();
  const when = useFormatDate(DATE_FORMAT);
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
    await tell(t('citas.helpMessage', { name: plan.matchWho ?? name, place: plan.place }));
    setHelped(true);
    void locate.run();
  });
  const started = datePhase(plan) !== 'planned';
  const silent = t(started ? 'citas.dateEndSilent' : 'citas.dateCancelSilent');
  const [leaving, setLeaving] = useState(false);
  const finish = async (text: string | null) => {
    await endDate(runtime, plan, text);
    router.replace('/citas');
  };
  const end = useAction(finish);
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
        <ListItem title={t('citas.dateCheckAt', { time: when(plan.checkAt) })} last />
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
      <StatusText variant="bodySm" tone="inkMuted" message={whereText} />
      <StatusText message={help.error} />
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
        label={t(started ? 'citas.dateEnd' : 'citas.dateCancel')}
        variant="secondary"
        block
        loading={end.busy}
        onPress={() =>
          void end.run(t(started ? 'citas.dateEndMessage' : 'citas.dateCancelMessage', { name }))
        }
      />
      <StatusText message={end.error} />
      <Button label={silent} variant="ghost" centered onPress={() => setLeaving(true)} />
      {leaving ? (
        <ConfirmSheet
          title={silent}
          text={t('citas.dateEndSilentText', { contact })}
          onConfirm={() => finish(null)}
          onClose={() => setLeaving(false)}
        />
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
    <Screen
      header={
        <ScreenHeader
          title={t(`citas.datePhase.${plan ? datePhase(plan) : 'inProgress'}`)}
          leading={<BackButton />}
        />
      }
    >
      {plan ? (
        <MessagingGate>{(runtime) => <InProgress runtime={runtime} plan={plan} />}</MessagingGate>
      ) : null}
      {data && !plan ? (
        <EmptyState
          icon="citas"
          title={t('citas.noDate')}
          text={t('citas.noDateText')}
          action={
            <Button
              label={t('messages.seeMatches')}
              onPress={() => router.push('/citas/matches')}
            />
          }
        />
      ) : null}
    </Screen>
  );
}
