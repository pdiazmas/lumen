import { DirectorySearchQuerySchema, type PublicProfile } from '@lumen/contracts';
import { Avatar, EmptyState, ListItem, TextField } from '@lumen/ui';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useChatParams } from '@/features/messaging/useChatParams';
import { directoryApi } from '@/messaging/api';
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

/** Nuevo mensaje (m-msg-nuevo-chat, MSG-01): buscar a alguien en LUMEN y abrir el chat. */
export default function NuevoChat() {
  const { t } = useTranslation();
  const { mode } = useChatParams();
  const [query, setQuery] = useState('');
  const results = useDirectorySearch(query);

  return (
    <Screen header={<ScreenHeader title={t('messages.newChat')} leading={<BackButton />} />}>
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
                onPress={() =>
                  router.replace({
                    pathname: '/mensajes/[id]',
                    params: { id: p.accountId, modo: mode },
                  })
                }
              />
            ))}
          </View>
        </ListSection>
      ) : null}
    </Screen>
  );
}
