import { announce, Button, E2eNotice, Sheet, Text, space } from '@lumen/ui';
import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { THREAD_PAGE, type MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import type { GroupRecord, StoredMessage } from '@/messaging/store';
import { useDayName } from '@/shell/useDayName';
import { useShownText } from './bodyText';
import type { ChatScope } from './ChatSettingsScreen';
import { MessageContent } from './MessageContent';
import { useNames } from './RichContent';
import { usePeerName } from './usePeerName';

interface ThreadProps extends ChatScope {
  group: GroupRecord | null;
  canReply: boolean;
  onActions: (m: StoredMessage) => void;
}

/** Quién escribe cada mensaje: en un grupo, con su etiqueta («Aina · Organiza»). */
function useAuthors(peerId: string, group: GroupRecord | null, messages: StoredMessage[]) {
  const senders = group ? [...new Set(messages.filter((m) => !m.mine).map((m) => m.senderId))] : [];
  const names = useNames(senders);
  const peerName = usePeerName(peerId);
  return (m: StoredMessage) => {
    if (!group) return peerName;
    const name = names[senders.indexOf(m.senderId)];
    return [name, group.labels[m.senderId]].filter(Boolean).join(' · ');
  };
}

const sameDay = (a: string, b: string) => new Date(a).toDateString() === new Date(b).toDateString();

/** El lector de pantalla dice lo que llega con el chat abierto. */
function useAnnounceIncoming(
  runtime: MessagingRuntime,
  messages: StoredMessage[] | null,
  authorOf: (m: StoredMessage) => string,
  onTop: boolean,
) {
  const shownText = useShownText(runtime);
  const last = messages?.at(-1);
  const seen = useRef<string | null>(null);
  const spoken = last && !last.mine ? `${authorOf(last)}: ${shownText(last)}` : '';
  useEffect(() => {
    if (!last) return;
    // Lo que ya estaba al abrir el chat no se anuncia: se lee recorriéndolo.
    if (onTop && seen.current && seen.current !== last.id && spoken) {
      announce(spoken);
    }
    seen.current = last.id;
  }, [last, spoken, onTop]);
}

/** Lo que separa los mensajes: el día, y dónde empieza lo que no se había leído. */
function Divider({ text, strong }: { text: string; strong?: boolean }) {
  return (
    <Text
      variant="caption"
      tone={strong ? 'ink' : 'inkMuted'}
      align="center"
      accessibilityRole="header"
      style={{ paddingVertical: space[2] }}
    >
      {text}
    </Text>
  );
}

/** Lo escrito que el servidor rechazó: se repite o se descarta. */
function FailedSheet({
  runtime,
  id,
  onClose,
}: {
  runtime: MessagingRuntime;
  id: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const decide = (action: Promise<void>) => {
    onClose();
    void action.catch(() => undefined);
  };
  return (
    <Sheet visible title={t('messages.pendingFailedTitle')} onClose={onClose}>
      <View style={{ gap: space[3] }}>
        <Text tone="inkMuted">{t('messages.pendingFailedText')}</Text>
        <Button
          label={t('messages.pendingRetry')}
          variant="solid"
          block
          onPress={() => decide(runtime.retryPending(id))}
        />
        <Button
          label={t('messages.pendingDiscard')}
          variant="ghost"
          block
          onPress={() => decide(runtime.discardPending(id))}
        />
      </View>
    </Sheet>
  );
}

/**
 * La conversación, con el día en que se escribió cada cosa. Se abre con los últimos mensajes y los
 * anteriores se piden: montar un historial largo entero dejaba la app parada (PERF-06).
 */
export function Thread({ runtime, peerId, mode, group, canReply, onActions }: ThreadProps) {
  const { t } = useTranslation();
  const dayName = useDayName();
  const [limit, setLimit] = useState(THREAD_PAGE);
  const read = useCallback(
    (r: MessagingRuntime) => r.thread(mode, peerId, limit),
    [mode, peerId, limit],
  );
  const messages = useMessagingData(read, { keep: true });
  const readPending = useCallback(
    (r: MessagingRuntime) => r.pendingIn(peerId, mode),
    [peerId, mode],
  );
  const [failed, setFailed] = useState<string | null>(null);
  const byId = useMemo(() => new Map((messages ?? []).map((m) => [m.id, m])), [messages]);
  // Al salir pasa de una lista a la otra: no se ve dos veces.
  const pending = useMessagingData(readPending)?.filter((p) => !byId.has(p.message.id));
  const authorOf = useAuthors(peerId, group, messages ?? []);
  // Debajo de otra pantalla (la ficha, una foto, una llamada) nadie lo está leyendo (R6B-02).
  const onTop = useIsFocused();
  useAnnounceIncoming(runtime, messages, authorOf, onTop);
  // Dónde empieza lo que no se había leído al abrir el chat: enseguida consta como leído.
  const [firstNew, setFirstNew] = useState<string | null>();
  if (messages && firstNew === undefined) setFirstNew(messages.find((m) => !m.read)?.id ?? null);
  const unread = messages?.some((m) => !m.read);
  useEffect(() => {
    if (unread && onTop) void runtime.markRead(mode, peerId).catch(() => undefined);
  }, [runtime, mode, peerId, unread, onTop]);

  // Sin un contenedor propio: la pantalla necesita cada mensaje suelto para no saltar al cargar más.
  return (
    <>
      <E2eNotice label={t(mode === 'dating' ? 'messages.e2eDating' : 'messages.e2e')} />
      <View style={{ paddingVertical: space[2] }}>
        {messages && messages.length >= limit ? (
          <Button
            label={t('messages.older')}
            variant="secondary"
            small
            centered
            onPress={() => setLimit(limit + THREAD_PAGE)}
          />
        ) : null}
      </View>
      {(messages ?? []).map((m, i) => {
        const before = messages![i - 1];
        const newDay = !before || !sameDay(before.sentAt, m.sentAt);
        const follows = !newDay && before.senderId === m.senderId && before.body.kind !== 'system';
        return (
          <View key={m.id} style={{ paddingTop: follows ? 2 : space[2] }}>
            {newDay ? <Divider text={dayName(m.sentAt)} /> : null}
            {m.id === firstNew ? <Divider text={t('messages.newMessages')} strong /> : null}
            <MessageContent
              runtime={runtime}
              message={m}
              author={authorOf(m)}
              showAuthor={!!group && !m.mine && !follows}
              quoted={m.replyTo ? byId.get(m.replyTo) : undefined}
              canReply={canReply}
              onActions={onActions}
            />
          </View>
        );
      })}
      {pending?.map(({ message, localUri, failed: rejected, leaving }) => (
        // Se ve desde que se escribe; sin conexión, sale solo al volver. Si el servidor lo rechazó, se toca para decidir.
        <View key={message.id} style={{ paddingTop: space[2] }}>
          <MessageContent
            runtime={runtime}
            message={message}
            localUri={localUri}
            status={rejected ? 'failed' : leaving ? 'leaving' : 'pending'}
            onActions={rejected ? (m) => setFailed(m.id) : undefined}
          />
        </View>
      ))}
      {failed ? (
        <FailedSheet runtime={runtime} id={failed} onClose={() => setFailed(null)} />
      ) : null}
    </>
  );
}
