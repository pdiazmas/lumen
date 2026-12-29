import { normalizeWord, type ModeKey } from '@lumen/contracts';
import {
  Button,
  Chip,
  EmptyState,
  IconButton,
  ListItem,
  ModeSwitcher,
  SecurityAlert,
  Text,
  TextField,
  space,
} from '@lumen/ui';
import { router, useIsFocused } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useCall } from '@/calls/useCall';
import { useBodyText } from '@/features/messaging/bodyText';
import { BackupNotice } from '@/features/messaging/BackupNotice';
import { chatTitle, ConversationRow } from '@/features/messaging/ConversationRow';
import { MatchesEmpty } from '@/features/messaging/MatchesEmpty';
import { MessagingGate } from '@/features/messaging/MessagingGate';
import { AllowNotices } from '@/features/notifications/AllowNotices';
import type { MessagingRuntime } from '@/messaging/runtime';
import { chatKey } from '@/messaging/store';
import { useMessagingData, usePeerNotice } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader, useOnScreenEnd } from '@/shell/Screen';
import { compiledModes } from '@/pillars/registry';

/** Filas que se pintan de una vez; las demás, al llegar al final. */
const ROWS = 40;

/**
 * Buscador de la bandeja. Escribir el código secreto muestra los chats ocultos (MSG-07): quien no
 * lo sabe no puede saber si hay alguno.
 */
function SecretSearch({
  runtime,
  query,
  setQuery,
}: {
  runtime: MessagingRuntime;
  query: string;
  setQuery: (query: string) => void;
}) {
  const { t } = useTranslation();
  if (runtime.showingHidden) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        <Text tone="inkMuted" style={{ flex: 1 }}>
          {t('messages.hiddenShown')}
        </Text>
        <Button
          label={t('messages.hideAgain')}
          small
          variant="secondary"
          onPress={() => runtime.hideAgain()}
        />
      </View>
    );
  }
  return (
    <TextField
      label={t('messages.searchChats')}
      search
      value={query}
      onChangeText={setQuery}
      autoCapitalize="none"
      autoCorrect={false}
      returnKeyType="search"
      onSubmitEditing={() =>
        void runtime.reveal(query).then((ok) => {
          if (ok) setQuery('');
        })
      }
    />
  );
}

function Inbox({ runtime, mode }: { runtime: MessagingRuntime; mode: ModeKey }) {
  const { t } = useTranslation();
  const [unreadOnly, setUnreadOnly] = useState(false);
  // Lo escrito filtra los chats por nombre; si es el código secreto, al enviarlo enseña los ocultos.
  const [query, setQuery] = useState('');
  const bodyText = useBodyText();
  const read = useCallback(
    async (r: MessagingRuntime) => {
      const { accepted, waiting } = await r.inbox(mode);
      const { drafts = {} } = await r.preferences();
      return { conversations: accepted, requests: waiting.length, drafts };
    },
    [mode],
  );
  const data = useMessagingData(read, { paused: !useIsFocused() });
  const all = data?.conversations ?? [];
  const wanted = normalizeWord(query.trim());
  const conversations = all.filter(
    (c) =>
      (!unreadOnly || c.unread > 0) &&
      normalizeWord(`${chatTitle(c, t)} ${bodyText(c.last.body)}`).includes(wanted),
  );
  const [shown, setShown] = useState(ROWS);
  const more = conversations.length > shown;
  useOnScreenEnd(more ? () => setShown((n) => n + ROWS) : null);
  // Donde solo se habla con un match no se puede empezar un chat buscando a alguien (R9B-04).
  const matchOnly = !!runtime.rules(mode).allows;
  const emptyInbox = matchOnly ? (
    <MatchesEmpty />
  ) : (
    <EmptyState icon="chat" title={t('messages.empty')} text={t('messages.emptyText')} />
  );
  const myNewDevice = usePeerNotice('newDeviceOf', runtime.accountId);
  return (
    <>
      {myNewDevice ? (
        // Un dispositivo que no se reconoce en la cuenta propia lee todos los chats: se dice aquí.
        <SecurityAlert
          tone="warning"
          title={t('messages.myNewDevice')}
          text={t('messages.myNewDeviceText')}
          actions={
            <Button
              label={t('messages.understood')}
              variant="secondary"
              small
              onPress={() => void runtime.dismissNotice('newDeviceOf', runtime.accountId)}
            />
          }
        />
      ) : null}
      <BackupNotice runtime={runtime} />
      <SecretSearch runtime={runtime} query={query} setQuery={setQuery} />
      <View style={{ flexDirection: 'row', gap: space[2] }}>
        <Chip
          label={t('messages.all')}
          selected={!unreadOnly}
          onPress={() => setUnreadOnly(false)}
        />
        <Chip
          label={t('messages.unread')}
          selected={unreadOnly}
          onPress={() => setUnreadOnly(true)}
        />
      </View>
      {data?.requests ? (
        <ListItem
          icon="notificacion"
          title={t('messages.requests')}
          subtitle={t('messages.requestsCount', { count: data.requests })}
          chevron
          last
          onPress={() => router.push({ pathname: '/mensajes/solicitudes', params: { modo: mode } })}
        />
      ) : null}
      {conversations.length ? (
        <View>
          {conversations.slice(0, shown).map((c, i) => (
            <ConversationRow
              key={c.peerId}
              conversation={c}
              draft={data?.drafts[chatKey(c)]}
              last={i === conversations.length - 1}
            />
          ))}
        </View>
      ) : wanted && all.length ? (
        <EmptyState icon="buscar" title={t('messages.noneFound')} />
      ) : unreadOnly && all.length ? (
        <EmptyState icon="confirmar" title={t('messages.noUnread')} />
      ) : data ? (
        // Mientras se leen los chats del móvil no se dice que no hay ninguno.
        emptyInbox
      ) : null}
    </>
  );
}

/** Mensajes (m-msg-chats, MSG-01): una bandeja por modo, que no se mezclan (NUC-10). */
export default function Mensajes() {
  const { t } = useTranslation();
  const [mode, setMode] = useState<ModeKey>('social');
  const { calls } = useCall();
  return (
    <Screen
      header={
        <ScreenHeader
          title={t('messages.title')}
          big
          leading={<BackButton />}
          actions={
            <>
              {calls ? (
                <IconButton
                  icon="telefono"
                  label={t('calls.calls')}
                  onPress={() =>
                    router.push({ pathname: '/mensajes/llamadas', params: { modo: mode } })
                  }
                />
              ) : null}
              <IconButton
                icon="anadir"
                label={t('messages.newChat')}
                onPress={() => router.push({ pathname: '/mensajes/nuevo', params: { modo: mode } })}
              />
            </>
          }
        />
      }
    >
      <ModeSwitcher
        modes={compiledModes().map((key) => ({ key, label: t(`modes.${key}`) }))}
        active={mode}
        onChange={(key) => setMode(key as ModeKey)}
        note={t('messages.modeNote')}
      />
      <AllowNotices />
      <MessagingGate>{(runtime) => <Inbox runtime={runtime} mode={mode} />}</MessagingGate>
      {/* Lo que se toca pocas veces va al final de la bandeja, no en la cabecera. */}
      <ListSection title={t('settings.title')}>
        <ListItem
          icon="candado"
          title={t('messages.privacy')}
          chevron
          onPress={() => router.push('/mensajes/privacidad')}
        />
        <ListItem
          icon="llave"
          title={t('messages.backup')}
          chevron
          last
          onPress={() => router.push('/mensajes/copia')}
        />
      </ListSection>
    </Screen>
  );
}
