import { SUPPORT_TEXT_MAX, SupportWriteSchema, type SupportWrite } from '@lumen/contracts';
import {
  Badge,
  ChatBubble,
  IconButton,
  SecurityAlert,
  StatusText,
  Text,
  TextField,
  space,
} from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useSendOnce } from '@/api/useSendOnce';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';
import { supportApi } from './api';

/**
 * Chat de un caso (m-trv-soporte-chat). No va cifrado de extremo a extremo: lo lee el equipo de
 * soporte, y por eso avisamos de que nunca pedirá códigos ni contraseñas (D-105).
 */
/** Cada cuánto se comprueba si el equipo ha contestado mientras el caso está abierto. */
const REFRESH_MS = 8_000;

export default function CaseChat() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, failed, missing, reload } = useFocusedResource(
    useCallback(() => supportApi.thread(id), [id]),
  );
  const time = useFormatDate({ hour: '2-digit', minute: '2-digit' });
  const day = useFormatDate({ dateStyle: 'medium', timeStyle: 'short' });
  const [text, setText] = useState('');
  const write = useSendOnce(useCallback((body: SupportWrite) => supportApi.write(id, body), [id]));
  const send = useAction(async () => {
    await write({ text: text.trim() });
    setText('');
    await reload();
  });
  const valid = SupportWriteSchema.safeParse({ text }).success;
  const kase = data?.case;
  // El equipo puede contestar con el caso abierto: se vuelve a mirar cada pocos segundos.
  useEffect(() => {
    const timer = setInterval(() => void reload(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [reload]);

  return (
    <Screen
      followEnd
      failed={failed && !data}
      loading={!data && !failed}
      missing={missing}
      onRefresh={reload}
      header={
        <ScreenHeader
          title={kase ? t('support.caseTitle', { ref: kase.ref }) : ''}
          leading={<BackButton />}
        />
      }
      footer={
        <View style={{ gap: space[2] }}>
          {kase?.status === 'resuelto' ? (
            <Text variant="bodySm" tone="inkMuted">
              {t('support.reopenHint')}
            </Text>
          ) : null}
          <StatusText message={send.error} />
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[2] }}>
            <View style={{ flex: 1 }}>
              <TextField
                label={t('support.compose')}
                value={text}
                onChangeText={setText}
                maxLength={SUPPORT_TEXT_MAX}
                multiline
                compact
              />
            </View>
            <IconButton
              icon="enviar"
              label={t('support.send')}
              filled
              onPress={valid && !send.busy ? () => void send.run() : undefined}
            />
          </View>
        </View>
      }
    >
      {kase ? (
        <View style={{ gap: space[1] }}>
          <Text variant="titleSm">{kase.subject}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
            <Badge label={t(`support.status.${kase.status}`)} tone="neutral" />
            <Text variant="bodySm" tone="inkMuted">
              {t('support.openedAt', { date: day(kase.openedAt) })}
            </Text>
          </View>
        </View>
      ) : null}
      <SecurityAlert tone="info" title={t('support.safeTitle')} text={t('support.safeText')} />
      {data?.messages.map((m) => (
        <ChatBubble
          key={m.id}
          mine={m.from === 'persona'}
          speaker={m.from === 'persona' ? t('messages.youName') : t('support.title')}
          label={m.staffName ? t('support.staff', { name: m.staffName }) : undefined}
          text={m.text}
          time={time(m.sentAt)}
        />
      ))}
    </Screen>
  );
}
