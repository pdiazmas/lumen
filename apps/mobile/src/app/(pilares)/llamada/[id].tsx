import { IdSchema } from '@lumen/contracts';
import { Text } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCall } from '@/calls/useCall';
import { useChatParams } from '@/features/messaging/useChatParams';
import { MessagingFallback } from '@/features/messaging/MessagingGate';

/**
 * Enlace para unirse a una llamada (MSG-18): lumen://llamada/<sala>. Se entra en la sala y se espera
 * a que quien la creó admita y envíe la clave por el chat cifrado.
 */
export default function UnirseLlamada() {
  const { t } = useTranslation();
  const id = IdSchema.safeParse(useLocalSearchParams<{ id?: string }>().id);
  const { mode } = useChatParams();
  const { calls } = useCall();
  const [failed, setFailed] = useState(false);
  const callId = id.success ? id.data : null;
  useEffect(() => {
    if (!calls || !callId) return;
    calls
      .joinLink(callId, mode)
      .then(() => router.replace('/llamada/actual'))
      .catch(() => setFailed(true));
  }, [calls, callId, mode]);
  if (failed || !callId) return <Text tone="danger">{t('calls.callFailed')}</Text>;
  return calls ? null : <MessagingFallback title={t('calls.calls')} />;
}
