import { Button, EmptyState, ListItem, SecurityAlert, StatusText, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { MessagingGate } from '@/features/messaging/MessagingGate';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging, useMessagingData } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useReloadAt } from '@/shell/useReloadAt';
import { useFormatDate } from '@/shell/useFormatDate';
import {
  askAgain,
  currentDate,
  DATE_FORMAT,
  endDate,
  datePhase,
  helpLocation,
  noteHelp,
  useHasWritten,
  type DatePhase,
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

/** Siempre a mano, no solo después de avisar: no depende de la conexión ni del contacto. */
function Emergency() {
  const { t } = useTranslation();
  return (
    <Button
      label={t('citas.call112')}
      variant="solid"
      icon="telefono"
      block
      onPress={() => void Linking.openURL(EMERGENCY)}
    />
  );
}

/** La pantalla de la cita: lo que hace falta con prisa va al pie, a la vista con cualquier letra. */
function DateScreen({
  phase = 'inProgress',
  help,
  helped,
  children,
}: {
  phase?: DatePhase;
  /** Lo que se puede hacer para pedir ayuda. */
  help?: ReactNode;
  /** Ya se ha pedido: al hacerlo se vuelve arriba, donde dice si ha llegado. */
  helped?: boolean;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Screen
      header={<ScreenHeader title={t(`citas.datePhase.${phase}`)} leading={<BackButton />} />}
      footer={help}
      resetKey={String(helped)}
    >
      {children}
    </Screen>
  );
}

/** Con quién, dónde y cuándo. */
function useSummary({ matchName: name, place, startsAt }: DatePlan): string {
  const { t } = useTranslation();
  const when = useFormatDate(DATE_FORMAT);
  return t('citas.dateSummary', { name, place, when: when(startsAt) });
}

/** Lo que se puede hacer aunque el chat no arranque (la cuenta congelada, o sin cifrado aún). */
function WithoutChat({ plan, phase }: { plan: DatePlan; phase: DatePhase }) {
  const summary = useSummary(plan);
  return (
    <DateScreen phase={phase} help={<Emergency />}>
      <Text>{summary}</Text>
      <MessagingGate>{() => null}</MessagingGate>
    </DateScreen>
  );
}

function InProgress({
  runtime,
  plan,
  phase,
  asked,
  next,
  reload,
}: {
  runtime: MessagingRuntime;
  plan: DatePlan;
  phase: DatePhase;
  /** Ya se ha preguntado si todo va bien. */
  asked: boolean;
  /** Cuándo se va a preguntar. */
  next: string | null;
  reload: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const when = useFormatDate(DATE_FORMAT);
  const hour = useFormatDate({ hour: '2-digit', minute: '2-digit' });
  const [justHelped, setJustHelped] = useState(false);
  const helped = justHelped || !!plan.helpedAt;
  const [where, setWhere] = useState<'Sent' | 'Failed' | null>(null);
  const waiting = useWaiting(plan.contactId);
  const written = useHasWritten(plan.contactId);
  const summary = useSummary(plan);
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
    setJustHelped(true);
    // El mensaje ya ha salido: si no se puede apuntar, no es un fallo de la ayuda.
    void noteHelp()
      .then(reload)
      .catch(() => undefined);
    void locate.run();
  });
  const goOn = useAction(async () => {
    await askAgain(t('citas.dateCheckNotice'));
    await reload();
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
        : plan.helpedAt && !waiting
          ? t('citas.helpAt', { time: hour(plan.helpedAt) })
          : null;
  return (
    <DateScreen
      phase={phase}
      helped={helped}
      help={
        <>
          <StatusText message={help.error} />
          <Button
            label={t('citas.needHelp')}
            variant="danger"
            block
            loading={help.busy}
            onPress={() => void help.run()}
          />
          <Emergency />
        </>
      }
    >
      {helped ? (
        <SecurityAlert
          tone="danger"
          title={t(waiting ? 'citas.helpNotSent' : 'citas.helpSent', { contact })}
          text={t(
            waiting ? 'citas.helpNotSentText' : written ? 'citas.helpCall' : 'citas.helpCallUnsure',
          )}
        />
      ) : null}
      <StatusText variant="bodySm" tone="inkMuted" message={whereText} />
      {waiting && !helped ? (
        <SecurityAlert
          title={t('citas.dateNotShared', { contact })}
          text={t('citas.dateNotSharedText')}
        />
      ) : null}
      {waiting ? null : (
        <SecurityAlert tone="success" title={t('citas.dateShared', { contact })} text={summary} />
      )}
      {asked ? (
        <SecurityAlert
          title={t('citas.dateAsk')}
          text={t('citas.dateAskText')}
          actions={
            <Button
              label={t('citas.dateGoOn')}
              variant="solid"
              small
              loading={goOn.busy}
              onPress={() => void goOn.run()}
            />
          }
        />
      ) : null}
      <StatusText message={goOn.error} />
      {next ? <ListItem title={t('citas.dateCheckAt', { time: when(next) })} last /> : null}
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
      <Button
        label={t(started ? 'citas.dateEnd' : 'citas.dateCancel')}
        variant="secondary"
        block
        loading={end.busy}
        onPress={() =>
          void end.run(
            started
              ? t('citas.dateEndMessage', { name, time: hour(new Date().toISOString()) })
              : t('citas.dateCancelMessage', { name }),
          )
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
    </DateScreen>
  );
}

/** Cita en curso (m-cit-sos, CIT-23): pedir ayuda al contacto con la ubicación o terminar la cita. */
export default function DateInProgress() {
  const { t } = useTranslation();
  const { data, reload } = useFocusedResource(
    useCallback(() => currentDate(t('citas.dateCheckNotice')), [t]),
  );
  const runtime = useMessaging((s) => s.runtime);
  const plan = data?.plan;
  // Con otra pregunta en camino, la cita sigue aunque sea larga.
  const elapsed = plan ? datePhase(plan) : 'inProgress';
  const phase = elapsed === 'over' && data?.next ? 'inProgress' : elapsed;
  // El cambio a «Cita en curso» y «¿Todo bien?» tienen que salir a su hora también a quien ya está mirando la cita.
  useReloadAt((phase === 'planned' ? plan?.startsAt : data?.next) ?? null, reload);
  if (plan && runtime)
    return (
      <InProgress
        runtime={runtime}
        plan={plan}
        phase={phase}
        asked={data.asked}
        next={data.next}
        reload={reload}
      />
    );
  if (plan) return <WithoutChat plan={plan} phase={phase} />;
  return (
    <DateScreen>
      {data ? (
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
    </DateScreen>
  );
}
