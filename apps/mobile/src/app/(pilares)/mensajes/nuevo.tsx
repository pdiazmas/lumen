import { DirectorySearchQuerySchema, IdSchema, type PublicProfile } from '@lumen/contracts';
import { Avatar, EmptyState, ListItem, Text, TextField } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useChatParams } from '@/features/messaging/useChatParams';
import { directoryApi } from '@/messaging/api';
import { useMessaging } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';

const DEBOUNCE_MS = 300;

/** Busca por @usuario con una pausa entre teclas, para no lanzar una petición por letra. */
function useDirectorySearch(query: string): PublicProfile[] | null {
  const [results, setResults] = useState<PublicProfile[] | null>(null);
  useEffect(() => {
    const parsed = DirectorySearchQuerySchema.safeParse({ q: query });
    if (!parsed.success) {
      setResults(null);
      return;
    }
    const { q } = parsed.data;
    let current = true;
    const timer = setTimeout(() => {
      directoryApi
        .search(q)
        .then((found) => current && setResults(found))
        .catch(() => current && setResults([]));
    }, DEBOUNCE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [query]);
  return results;
}

const validId = (value: string | undefined) => {
  const parsed = IdSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
};

/** Para qué se busca a alguien: abrir un chat, reenviarle un mensaje o compartir su contacto (MSG-10, MSG-36). */
function usePurpose() {
  const { mode } = useChatParams();
  const params = useLocalSearchParams<{ reenviar?: string; compartirCon?: string }>();
  const runtime = useMessaging((s) => s.runtime);
  const forwardId = validId(params.reenviar);
  const shareWith = validId(params.compartirCon);
  const openChat = (id: string) =>
    router.replace({ pathname: '/mensajes/[id]', params: { id, modo: mode } });

  if (runtime && forwardId) {
    return {
      title: 'messages.forwardTo',
      choose: async (p: PublicProfile) => {
        const message = await runtime.message(forwardId);
        if (message) await runtime.forward(message, p.accountId);
        openChat(p.accountId);
      },
    };
  }
  if (runtime && shareWith) {
    return {
      title: 'messages.shareContact',
      choose: async ({ accountId, username, displayName }: PublicProfile) => {
        await runtime.send(shareWith, mode, {
          kind: 'contact',
          contact: { accountId, username, displayName },
        });
        router.back();
      },
    };
  }
  return { title: 'messages.newChat', choose: async (p: PublicProfile) => openChat(p.accountId) };
}

/** Nuevo mensaje (m-msg-nuevo-chat, MSG-01): buscar a alguien en LUMEN y abrir el chat. */
export default function NuevoChat() {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const results = useDirectorySearch(query);
  const purpose = usePurpose();
  const choose = useAction(purpose.choose);

  return (
    <Screen header={<ScreenHeader title={t(purpose.title)} leading={<BackButton />} />}>
      <TextField
        label={t('messages.search')}
        value={query}
        onChangeText={setQuery}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus
      />
      {results && results.length === 0 ? (
        <EmptyState icon="buscar" title={t('messages.noResults')} />
      ) : null}
      {results?.length ? (
        <ListSection title={t('messages.contacts')}>
          <View>
            {results.map((p, i) => (
              <ListItem
                key={p.accountId}
                leading={<Avatar name={p.displayName ?? p.username} verified={p.verified} />}
                title={p.displayName ?? `@${p.username}`}
                subtitle={`@${p.username}`}
                last={i === results.length - 1}
                onPress={choose.busy ? undefined : () => void choose.run(p)}
              />
            ))}
          </View>
        </ListSection>
      ) : null}
      {choose.error ? <Text tone="danger">{t('messages.sendFailed')}</Text> : null}
    </Screen>
  );
}
