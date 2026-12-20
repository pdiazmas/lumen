import { Avatar, Badge, ListItem, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { safetyApi } from '@/api/safety';
import { useAction } from '@/api/useAction';
import { CallButtons } from '@/features/calls/CallButtons';
import { ChatSettingsScreen, type ChatScope } from '@/features/messaging/ChatSettingsScreen';
import { HiddenChatSwitch } from '@/features/messaging/HiddenChatSwitch';
import { ReportSheet } from '@/features/messaging/ReportSheet';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import { ListSection } from '@/shell/ListSection';

function ContactInfo({ runtime, peerId, mode }: ChatScope) {
  const { t } = useTranslation();
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);
  const read = useCallback(
    async (r: MessagingRuntime) => ({
      profile: await r.profile(peerId),
      chat: await r.chat(peerId),
    }),
    [peerId],
  );
  const data = useMessagingData(read);
  const block = useAction(async () => {
    await safetyApi.block(peerId);
    router.dismissTo('/mensajes');
  });
  if (!data) return null;
  const { profile, chat } = data;
  const name = profile.displayName ?? `@${profile.username}`;
  const params = { id: peerId, modo: mode };
  return (
    <>
      <View style={{ alignItems: 'center', gap: space[1] }}>
        <Avatar name={name} large />
        <Text variant="titleMd">{name}</Text>
        {profile.verified ? <Badge label={t('messages.verifiedAccount')} tone="verified" /> : null}
        <Text tone="inkMuted">{`@${profile.username}`}</Text>
        <View style={{ flexDirection: 'row', gap: space[2] }}>
          <CallButtons peerId={peerId} mode={mode} />
        </View>
      </View>
      <ListSection title={t('messages.chatPrivacy')}>
        <View>
          <ListItem
            icon="candado"
            title={t('messages.e2e')}
            subtitle={t('messages.e2eTap')}
            chevron
            onPress={() => router.push({ pathname: '/mensajes/verificar/[id]', params })}
          />
          <ListItem
            title={t('messages.disappearing')}
            trailing={<Text tone="inkMuted">{t(`messages.timers.${chat.timer ?? 'off'}`)}</Text>}
            chevron
            onPress={() => router.push({ pathname: '/mensajes/temporales/[id]', params })}
          />
          <HiddenChatSwitch runtime={runtime} chat={chat} label={t('messages.lockChat')} last />
        </View>
      </ListSection>
      <View>
        <ListItem icon="alerta" title={t('messages.report')} onPress={() => setReporting(true)} />
        <ListItem
          icon="cerrar"
          title={t('messages.blockName', { name })}
          last
          onPress={block.busy ? undefined : () => void block.run()}
        />
      </View>
      {block.error ? <Text tone="danger">{block.error}</Text> : null}
      {reported ? <Text tone="inkMuted">{t('messages.reportDone')}</Text> : null}
      {reporting ? (
        <ReportSheet
          runtime={runtime}
          message={{ peerId, mode, senderId: peerId }}
          onClose={() => setReporting(false)}
          onDone={() => {
            setReporting(false);
            setReported(true);
          }}
        />
      ) : null}
    </>
  );
}

/** Info del contacto (m-msg-contacto): cifrado, temporales, código secreto, denunciar y bloquear. */
export default function Contacto() {
  const { t } = useTranslation();
  return (
    <ChatSettingsScreen title={t('messages.contactInfo')}>
      {(scope) => <ContactInfo {...scope} />}
    </ChatSettingsScreen>
  );
}
