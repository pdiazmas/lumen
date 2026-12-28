import { DISAPPEARING_TIMERS, type DisappearingTimer } from '@lumen/contracts';
import { ListItem, SecurityAlert, StatusText, Text } from '@lumen/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { ChatSettingsScreen, type ChatScope } from '@/features/messaging/ChatSettingsScreen';
import { HiddenChatSwitch } from '@/features/messaging/HiddenChatSwitch';
import { canRename } from '@/messaging/groups';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import { ListSection } from '@/shell/ListSection';

const OPTIONS: (DisappearingTimer | null)[] = [null, ...DISAPPEARING_TIMERS];

function Disappearing({ runtime, peerId, mode }: ChatScope) {
  const { t } = useTranslation();
  const read = useCallback(
    async (r: MessagingRuntime) => ({
      chat: await r.chat(peerId, mode),
      group: await r.group(peerId),
    }),
    [peerId, mode],
  );
  const data = useMessagingData(read);
  const setTimer = useAction((seconds: DisappearingTimer | null) =>
    runtime.setTimer(peerId, mode, seconds),
  );
  if (!data) return null;
  const { chat, group } = data;
  // Cambiarlo en una solicitud le diría a quien escribe que la has abierto (R6B-05).
  const editable = chat.accepted && (!group || canRename(group, runtime.accountId));
  return (
    <>
      <Text tone="inkMuted">
        {t(group ? 'messages.disappearingIntroGroup' : 'messages.disappearingIntro')}
      </Text>
      <ListSection title={t('messages.duration')} radiogroup={editable}>
        {editable ? null : (
          <ListItem
            title={t(`messages.timers.${chat.timer ?? 'off'}`)}
            subtitle={t(chat.accepted ? 'messages.timerAdminsOnly' : 'messages.timerRequest')}
            last
          />
        )}
        <View>
          {(editable ? OPTIONS : []).map((seconds, i) => (
            <ListItem
              key={seconds ?? 'off'}
              title={t(`messages.timers.${seconds ?? 'off'}`)}
              selected={chat.timer === seconds}
              last={i === OPTIONS.length - 1}
              onPress={!setTimer.busy ? () => void setTimer.run(seconds) : undefined}
            />
          ))}
        </View>
      </ListSection>
      <StatusText message={setTimer.error} />
      <ListSection title={t('messages.secretCode')}>
        <HiddenChatSwitch
          runtime={runtime}
          chat={chat}
          mode={mode}
          label={t('messages.hideChat')}
          description={t('messages.hideChatSub')}
          last
        />
      </ListSection>
      <SecurityAlert
        tone="info"
        title={t('messages.captureWarning')}
        text={t('messages.captureWarningText')}
      />
    </>
  );
}

/** Mensajes temporales (m-msg-temporales, MSG-06 y MSG-07). */
export default function Temporales() {
  const { t } = useTranslation();
  return (
    <ChatSettingsScreen title={t('messages.disappearing')}>
      {(scope) => <Disappearing {...scope} />}
    </ChatSettingsScreen>
  );
}
