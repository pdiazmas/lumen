import { StatusText, Text, size, space, type ColorToken } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { goneName } from './usePeerName';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging, useMessagingData } from '@/messaging/state';
import type { MessageBody, WithBody } from '@/messaging/store';
import { useFormatDate } from '@/shell/useFormatDate';
import { ProgressBar } from '@/shell/ProgressBar';
import { systemKey } from './bodyText';
import { useBubbleWidth } from './useBubbleWidth';

/** Todavía no se sabe cómo se llama. */
export const UNKNOWN_NAME = '…';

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
          .map(async (id) =>
            id === r.accountId
              ? t('messages.youName')
              : ((await r.displayName(id).catch(goneName(t))) ?? UNKNOWN_NAME),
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
        // «Aina te añadió» y no «Aina añadió a Tú».
        context:
          body.actorId === me
            ? 'me'
            : body.targetIds.length === 1 && body.targetIds[0] === me
              ? 'toMe'
              : undefined,
      })}
    </Text>
  );
}

/** Ancho mínimo de una tarjeta dentro de la burbuja. */
const CARD_WIDTH = 220;

interface CardProps<K extends 'poll' | 'event'> {
  message: WithBody<K>;
  tone: ColorToken;
  /** Aún no ha salido de este móvil: se ve, pero no se puede contestar. */
  disabled?: boolean;
  onLongPress?: () => void;
}

/** Encuesta (MSG-13): un toque vota; otro toque en la misma opción retira el voto. */
export function PollCard({
  runtime,
  message,
  tone,
  disabled,
  onLongPress,
}: CardProps<'poll'> & { runtime: MessagingRuntime }) {
  const { t } = useTranslation();
  const minWidth = useBubbleWidth(CARD_WIDTH);
  const [failed, setFailed] = useState(false);
  const { question, options, multiple } = message.body.poll;
  const votes = message.votes ?? {};
  const voters = Object.keys(votes).length;
  const mine = votes[runtime.accountId] ?? [];
  const count = (i: number) => Object.values(votes).filter((c) => c.includes(i)).length;

  const choose = (i: number) => {
    const has = mine.includes(i);
    const next = multiple ? (has ? mine.filter((c) => c !== i) : [...mine, i]) : has ? [] : [i];
    setFailed(false);
    void runtime.vote(message, next).catch(() => setFailed(true));
  };

  return (
    <View style={{ gap: space[2], minWidth }}>
      <Text variant="label" tone={tone}>
        {question}
      </Text>
      {options.map((option, i) => {
        const share = voters ? count(i) / voters : 0;
        return (
          <Pressable
            key={option}
            accessibilityRole="button"
            accessibilityValue={{
              text: t(mine.includes(i) ? 'common.checked' : 'common.unchecked'),
            }}
            accessibilityLabel={t('messages.voteFor', { option, percent: Math.round(share * 100) })}
            disabled={disabled}
            onPress={() => choose(i)}
            onLongPress={onLongPress}
            style={{ gap: space[1], minHeight: size.touch, justifyContent: 'center' }}
          >
            <View style={{ flexDirection: 'row', gap: space[3] }}>
              <Text variant="bodySm" tone={tone} style={{ flex: 1 }}>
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
      <StatusText variant="caption" message={failed ? t('messages.actionFailed') : null} />
    </View>
  );
}

/** Evento (MSG-14): resumen en el chat; al tocarlo se abre con la asistencia. */
export function EventCard({ message, tone, disabled, onLongPress }: CardProps<'event'>) {
  const { t } = useTranslation();
  const minWidth = useBubbleWidth(CARD_WIDTH);
  const when = useFormatDate({ dateStyle: 'full', timeStyle: 'short' });
  const { title, startsAt, place } = message.body.event;
  const answers = Object.values(message.rsvps ?? {});
  const summary = t('messages.eventSummary', {
    count: answers.filter((a) => a === 'yes').length,
    maybe: answers.filter((a) => a === 'maybe').length,
  });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[`${t('messages.event')}: ${title}`, when(startsAt), place, summary]
        .filter(Boolean)
        .join('. ')}
      disabled={disabled}
      onLongPress={onLongPress}
      onPress={() => router.push({ pathname: '/mensajes/evento/[id]', params: { id: message.id } })}
      style={{ gap: space[1], minWidth }}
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
        {summary}
      </Text>
    </Pressable>
  );
}
