import { EmptyState, Text } from '@lumen/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ConversationRow } from '@/features/messaging/ConversationRow';
import { MessagingGate } from '@/features/messaging/MessagingGate';
import { useChatParams } from '@/features/messaging/useChatParams';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';

/** Solicitudes de mensaje (m-msg-solicitudes, MSG-33): desconocidos, aparte de la bandeja. */
export default function Solicitudes() {
  const { t } = useTranslation();
  const { mode } = useChatParams();
  const read = useCallback((r: MessagingRuntime) => r.requests(mode), [mode]);
  const requests = useMessagingData(read) ?? [];
  return (
    <Screen header={<ScreenHeader title={t('messages.requests')} leading={<BackButton />} />}>
      <MessagingGate>
        {() =>
          requests.length ? (
            <>
              <Text tone="inkMuted">{t('messages.requestsIntro')}</Text>
              <View>
                {requests.map((c, i) => (
                  <ConversationRow
                    key={c.peerId}
                    conversation={c}
                    last={i === requests.length - 1}
                  />
                ))}
              </View>
            </>
          ) : (
            <EmptyState
              icon="chat"
              title={t('messages.requestsEmpty')}
              text={t('messages.requestsIntro')}
            />
          )
        }
      </MessagingGate>
    </Screen>
  );
}
