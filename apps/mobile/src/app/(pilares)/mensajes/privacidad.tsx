import { ListItem, Switch, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { MessagingGate } from '@/features/messaging/MessagingGate';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';

const readPreferences = (r: MessagingRuntime) => r.preferences();

/**
 * Privacidad de mensajes (m-msg-privacidad-msg, MSG-34). LUMEN no envía la última conexión ni el
 * estado en línea a nadie (D-41); las confirmaciones de lectura son recíprocas.
 */
export default function PrivacidadMensajes() {
  const { t } = useTranslation();
  const preferences = useMessagingData(useCallback(readPreferences, []));
  const nobody = <Text tone="inkMuted">{t('messages.nobody')}</Text>;
  return (
    <Screen header={<ScreenHeader title={t('messages.privacy')} leading={<BackButton />} />}>
      <ListSection title={t('messages.whoCanSee')}>
        <View>
          <ListItem title={t('messages.lastSeen')} trailing={nobody} />
          <ListItem title={t('messages.online')} trailing={nobody} last />
        </View>
      </ListSection>
      <Text tone="inkMuted">{t('messages.presenceNote')}</Text>
      <MessagingGate>
        {(runtime) => (
          <View>
            <Switch
              label={t('messages.readReceipts')}
              description={t('messages.readReceiptsSub')}
              value={preferences?.readReceipts ?? true}
              onChange={(v) => void runtime.setReadReceipts(v)}
            />
            <ListItem
              title={t('messages.blocked')}
              chevron
              last
              onPress={() => router.push('/privacidad/bloqueados')}
            />
          </View>
        )}
      </MessagingGate>
    </Screen>
  );
}
