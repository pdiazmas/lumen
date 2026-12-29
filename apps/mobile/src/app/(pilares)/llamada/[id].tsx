import { IdSchema } from '@lumen/contracts';
import { Button, EmptyState } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert } from 'react-native';
import type { CallManager } from '@/calls/manager';
import { useCall } from '@/calls/useCall';
import { CallsGate } from '@/features/calls/CallsGate';
import { useChatParams } from '@/features/messaging/useChatParams';
import { usePeerName } from '@/features/messaging/usePeerName';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';

function LinkScreen({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
  const { t } = useTranslation();
  return (
    <Screen
      header={<ScreenHeader title={t('calls.linkTitle')} leading={<BackButton />} />}
      footer={footer}
    >
      {children}
    </Screen>
  );
}

/** Antes de entrar se dice quién invita y qué se enciende: abrir un enlace no abre el micrófono. */
function Lobby({ calls, callId, hostId }: { calls: CallManager; callId: string; hostId: string }) {
  const { t } = useTranslation();
  const { mode } = useChatParams();
  const host = usePeerName(hostId);
  const own = useMessagingData(
    useCallback(async (r: MessagingRuntime) => r.accountId === hostId, [hostId]),
  );
  // Se pasa a la llamada al momento, con su botón de colgar; si no se puede entrar, lo cuenta ella.
  const join = () => {
    if (calls.call && calls.call.id !== callId) return Alert.alert(t('calls.alreadyInCall'));
    void calls.joinLink(callId, mode, hostId).catch(() => undefined);
    router.replace('/llamada/actual');
  };
  return (
    <LinkScreen footer={<Button label={t('calls.join')} block onPress={join} />}>
      <EmptyState
        icon="video"
        title={own ? t('calls.linkTitle') : t('calls.joinFrom', { name: host })}
        text={own ? t('calls.joinOwn') : t('calls.joinText')}
      />
    </LinkScreen>
  );
}

/**
 * Enlace para unirse a una llamada (MSG-18): lumen://llamada/<sala>?de=<cuenta>. Se entra en la sala y
 * se espera a que quien la creó admita y envíe la clave por el chat cifrado.
 */
export default function UnirseLlamada() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string; de?: string }>();
  const id = IdSchema.safeParse(params.id);
  const host = IdSchema.safeParse(params.de);
  const { calls } = useCall();
  if (!id.success || !host.success) {
    return (
      <LinkScreen>
        <EmptyState icon="video" title={t('calls.badLink')} />
      </LinkScreen>
    );
  }
  if (!calls) {
    return (
      <LinkScreen>
        <CallsGate>{() => null}</CallsGate>
      </LinkScreen>
    );
  }
  return <Lobby calls={calls} callId={id.data} hostId={host.data} />;
}
