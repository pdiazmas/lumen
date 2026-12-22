import { type ModeKey } from '@lumen/contracts';
import {
  Button,
  Chip,
  EmptyState,
  IconButton,
  ListItem,
  ModeSwitcher,
  Text,
  TextField,
  space,
} from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { ConversationRow } from '@/features/messaging/ConversationRow';
import { MessagingGate } from '@/features/messaging/MessagingGate';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { compiledModes } from '@/pillars/registry';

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
  const read = useCallback(
    async (r: MessagingRuntime) => ({
      conversations: await r.conversations(mode),
      requests: (await r.requests(mode)).length,
    }),
    [mode],
  );
  const data = useMessagingData(read);
  const conversations = (data?.conversations ?? []).filter((c) => !unreadOnly || c.unread > 0);
  return (
    <>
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
          {conversations.map((c, i) => (
            <ConversationRow
              key={c.peerId}
              conversation={c}
              query={query}
              last={i === conversations.length - 1}
            />
          ))}
        </View>
      ) : data ? (
        // Mientras se leen los chats del móvil no se dice que no hay ninguno.
        <EmptyState icon="chat" title={t('messages.empty')} text={t('messages.emptyText')} />
      ) : null}
    </>
  );
}

/** Mensajes (m-msg-chats, MSG-01): una bandeja por modo, que no se mezclan (NUC-10). */
export default function Mensajes() {
  const { t } = useTranslation();
  const [mode, setMode] = useState<ModeKey>('social');
  return (
    <Screen
      header={
        <ScreenHeader
          title={t('messages.title')}
          big
          leading={<BackButton />}
          actions={
            <>
              <IconButton
                icon="telefono"
                label={t('calls.calls')}
                onPress={() => router.push('/mensajes/llamadas')}
              />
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
