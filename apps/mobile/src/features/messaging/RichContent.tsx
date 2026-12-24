import { Text, space, type ColorToken } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging, useMessagingData } from '@/messaging/state';
import type { MessageBody, WithBody } from '@/messaging/store';
import { useFormatDate } from '@/shell/useFormatDate';
import { ProgressBar } from '@/shell/ProgressBar';
import { systemKey } from './bodyText';

/** Nombres de varias cuentas; la propia se muestra como «Tú». */
export function useNames(ids: string[]): string[] {
  const { t } = useTranslation();
  const key = ids.join(',');
  const read = useCallback(
    (r: MessagingRuntime) =>
      Promise.all(
        key
          .split(',')
          .filter(Boolean)
          .map((id) =>
            id === r.accountId ? t('messages.youName') : r.displayName(id).catch(() => ''),
          ),
      ),
    [key, t],
  );
  return useMessagingData(read) ?? [];
}

/** Aviso centrado del grupo: «Aina añadió a Jordi». */
export function SystemNotice({ body }: { body: Extract<MessageBody, { kind: 'system' }> }) {
  const { t } = useTranslation();
  const me = useMessaging((s) => s.runtime?.accountId);
  const [actor = '', ...targets] = useNames([body.actorId, ...body.targetIds]);
  return (
    <Text variant="caption" tone="inkMuted" align="center">
      {t(`messages.group.${systemKey(body)}`, {
        actor,
        targets: targets.join(', '),
        duration: body.timer ? t(`messages.timers.${body.timer}`) : undefined,
        context: body.actorId === me ? 'me' : undefined,
      })}
    </Text>
  );
}

/** Encuesta (MSG-13): un toque vota; otro toque en la misma opción retira el voto. */
export function PollCard({
  runtime,
  message,
  tone,
}: {
  runtime: MessagingRuntime;
  message: WithBody<'poll'>;
  tone: ColorToken;
}) {
  const { t } = useTranslation();
  const { question, options, multiple } = message.body.poll;
  const votes = message.votes ?? {};
  const voters = Object.keys(votes).length;
  const mine = votes[runtime.accountId] ?? [];
  const count = (i: number) => Object.values(votes).filter((c) => c.includes(i)).length;

  const choose = (i: number) => {
    const has = mine.includes(i);
    const next = multiple ? (has ? mine.filter((c) => c !== i) : [...mine, i]) : has ? [] : [i];
    void runtime.vote(message, next).catch(() => undefined);
  };

  return (
    <View style={{ gap: space[2], minWidth: 220 }}>
      <Text variant="label" tone={tone}>
        {question}
      </Text>
      {options.map((option, i) => {
        const share = voters ? count(i) / voters : 0;
        return (
          <Pressable
            key={option}
            accessibilityRole={multiple ? 'checkbox' : 'radio'}
            accessibilityState={{ checked: mine.includes(i) }}
            accessibilityValue={{
              text: t(mine.includes(i) ? 'common.checked' : 'common.unchecked'),
            }}
            accessibilityLabel={t('messages.voteFor', { option, percent: Math.round(share * 100) })}
            onPress={() => choose(i)}
            style={{ gap: space[1] }}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text variant="bodySm" tone={tone}>
                {mine.includes(i) ? `✓ ${option}` : option}
              </Text>
              <Text variant="bodySm" tone={tone}>
                {count(i)}
              </Text>
            </View>
            <ProgressBar value={share} tone={tone} />
          </Pressable>
        );
      })}
      <Text variant="caption" tone={tone}>
        {`${t('messages.votes', { count: voters })} · ${t(multiple ? 'messages.manyChoices' : 'messages.oneChoice')}`}
      </Text>
    </View>
  );
}

/** Evento (MSG-14): resumen en el chat; al tocarlo se abre con la asistencia. */
export function EventCard({ message, tone }: { message: WithBody<'event'>; tone: ColorToken }) {
  const { t } = useTranslation();
  const when = useFormatDate({ dateStyle: 'full', timeStyle: 'short' });
  const { title, startsAt, place } = message.body.event;
  const answers = Object.values(message.rsvps ?? {});
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${t('messages.event')}: ${title}`}
      onPress={() => router.push({ pathname: '/mensajes/evento/[id]', params: { id: message.id } })}
      style={{ gap: space[1], minWidth: 220 }}
    >
      <Text variant="caption" tone={tone}>
        {t('messages.event')}
      </Text>
      <Text variant="label" tone={tone}>
        {title}
      </Text>
      <Text variant="bodySm" tone={tone}>
        {when(startsAt)}
      </Text>
      {place ? (
        <Text variant="bodySm" tone={tone}>
          {place}
        </Text>
      ) : null}
      <Text variant="caption" tone={tone}>
        {t('messages.eventSummary', {
          yes: answers.filter((a) => a === 'yes').length,
          maybe: answers.filter((a) => a === 'maybe').length,
        })}
      </Text>
    </Pressable>
  );
}
