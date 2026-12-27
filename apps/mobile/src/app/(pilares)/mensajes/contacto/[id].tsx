import { Avatar, Badge, ListItem, StatusText, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { CallButtons } from '@/features/calls/CallButtons';
import { ChatSettingsScreen, type ChatScope } from '@/features/messaging/ChatSettingsScreen';
import { HiddenChatSwitch } from '@/features/messaging/HiddenChatSwitch';
import { ReportSheet } from '@/features/messaging/ReportSheet';
import { UNKNOWN_NAME } from '@/features/messaging/RichContent';
import { useChatPaused } from '@/features/messaging/useChatPaused';
import { useBlocked } from '@/features/messaging/useBlocked';
import { usePeerName } from '@/features/messaging/usePeerName';
import { blockAccount } from '@/messaging/blockAccount';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { useLeavePerson } from '@/shell/navigation';

function ContactInfo({ runtime, peerId, mode }: ChatScope) {
  const { t } = useTranslation();
  const leave = useLeavePerson(peerId, '/mensajes');
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);
  const [blocked, setBlocked] = useBlocked(peerId);
  const paused = useChatPaused(peerId, mode);
  const [confirming, setConfirming] = useState<'block' | 'delete' | null>(null);
  const read = useCallback(
    async (r: MessagingRuntime) => ({
      // De una cuenta que ya no está también se borra el chat, y se denuncia.
      profile: await r.profile(peerId).catch(() => null),
      chat: await r.chat(peerId, mode),
    }),
    [peerId, mode],
  );
  const data = useMessagingData(read);
  const known = usePeerName(peerId);
  if (!data) return null;
  const { profile, chat } = data;
  const name = (profile ? (profile.displayName ?? `@${profile.username}`) : known) || UNKNOWN_NAME;
  const params = { id: peerId, modo: mode };
  return (
    <>
      <View style={{ alignItems: 'center', gap: space[1] }}>
        <Avatar name={name} large />
        <Text variant="titleMd" align="center">
          {name}
        </Text>
        {profile?.verified ? (
          <Badge label={t('messages.verifiedAccount')} tone="verified" align="center" />
        ) : null}
        {profile ? (
          <>
            <Text tone="inkMuted">{`@${profile.username}`}</Text>
            <View style={{ flexDirection: 'row', gap: space[2] }}>
              {blocked || paused ? null : <CallButtons peerId={peerId} mode={mode} />}
            </View>
          </>
        ) : null}
      </View>
      {mode === 'dating' && !paused ? (
        <ListItem
          icon="citas"
          title={t('citas.seeMatch')}
          subtitle={t('citas.seeMatchText')}
          chevron
          last
          onPress={() => router.push(`/citas/match/${peerId}`)}
        />
      ) : null}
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
          <HiddenChatSwitch
            runtime={runtime}
            chat={chat}
            mode={mode}
            label={t('messages.hideChat')}
            description={t('messages.hideChatSub')}
            last
          />
        </View>
      </ListSection>
      <View>
        <ListItem icon="alerta" title={t('messages.report')} onPress={() => setReporting(true)} />
        {blocked ? (
          <ListItem
            icon="cerrar"
            title={t('messages.youBlocked', { name })}
            subtitle={t('messages.unblock')}
            chevron
            onPress={() => router.push('/privacidad/bloqueados')}
          />
        ) : (
          <ListItem
            icon="cerrar"
            title={t('messages.blockName', { name })}
            onPress={() => setConfirming('block')}
          />
        )}
        <ListItem
          icon="papelera"
          title={t('messages.deleteChat')}
          last
          onPress={() => setConfirming('delete')}
        />
      </View>
      <StatusText tone="inkMuted" message={reported ? t('messages.reportDone') : null} />
      {confirming === 'block' ? (
        <ConfirmSheet
          danger
          title={t('messages.blockName', { name })}
          text={t(mode === 'dating' ? 'citas.blockText' : 'messages.blockConfirmText', { name })}
          onClose={() => setConfirming(null)}
          onConfirm={async () => {
            await blockAccount(peerId);
            await runtime.partWays(peerId, mode);
            leave();
          }}
        />
      ) : null}
      {confirming === 'delete' ? (
        <ConfirmSheet
          danger
          title={t('messages.deleteChat')}
          text={t('messages.deleteChatText')}
          onClose={() => setConfirming(null)}
          onConfirm={async () => {
            await runtime.forget(mode, peerId);
            leave();
          }}
        />
      ) : null}
      {reporting ? (
        <ReportSheet
          runtime={runtime}
          message={{ peerId, mode, senderId: peerId }}
          onClose={() => setReporting(false)}
          onDone={(alsoBlocked) => {
            setReporting(false);
            if (runtime.rules(mode).onPart) return leave();
            setReported(true);
            if (alsoBlocked) setBlocked(true);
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
