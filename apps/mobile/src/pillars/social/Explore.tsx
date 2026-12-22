import { INTERESTS, type ExploreSearch, type Interest } from '@lumen/contracts';
import { Chip, ListItem, Text, TextField, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { PersonAvatar } from './PersonAvatar';
import { discoveryApi } from './api';
import { PostList } from './PostList';
import { nameOf } from './profileName';

const SEARCH_DELAY_MS = 300;
const INTEREST_KEYS = Object.keys(INTERESTS) as Interest[];

/** Resultados de buscar: personas, etiquetas y lugares. */
function SearchResults({ results }: { results: ExploreSearch }) {
  const { t } = useTranslation();
  const rows = [
    ...results.accounts.map((a) => ({
      key: `a-${a.accountId}`,
      leading: <PersonAvatar person={a} />,
      title: nameOf(a),
      subtitle: `@${a.username}`,
      open: () =>
        router.push({ pathname: '/social/perfil/[usuario]', params: { usuario: a.username } }),
    })),
    ...results.tags.map((tag) => ({
      key: `t-${tag.tag}`,
      icon: 'buscar' as const,
      title: `#${tag.tag}`,
      subtitle: t('social.hashtagPosts', { count: tag.posts }),
      open: () => router.push({ pathname: '/social/etiqueta/[tag]', params: { tag: tag.tag } }),
    })),
    ...results.places.map((place) => ({
      key: `p-${place.name}`,
      icon: 'ubicacion' as const,
      title: place.name,
      subtitle: t('social.hashtagPosts', { count: place.posts }),
      open: () => router.push({ pathname: '/social/lugar', params: { nombre: place.name } }),
    })),
  ];
  if (!rows.length) return <Text tone="inkMuted">{t('social.noResults')}</Text>;
  return (
    <View>
      {rows.map((row, i) => (
        <ListItem
          key={row.key}
          leading={'leading' in row ? row.leading : undefined}
          icon={'icon' in row ? row.icon : undefined}
          title={row.title}
          subtitle={row.subtitle}
          last={i === rows.length - 1}
          onPress={row.open}
        />
      ))}
    </View>
  );
}

/**
 * Explorar (m-soc-explorar, SOC-12): buscar personas, etiquetas y lugares, y una cuadrícula de lo
 * que gusta de cuentas que aún no sigues, por interés.
 */
export default function Explore() {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [interest, setInterest] = useState<Interest | null>(null);
  const [results, setResults] = useState<ExploreSearch | null>(null);
  const [searchFailed, setSearchFailed] = useState(false);
  const q = query.trim();
  useEffect(() => {
    if (!q) return setResults(null);
    let current = true;
    const timer = setTimeout(() => {
      discoveryApi
        .search(q)
        .then((found) => {
          if (!current) return;
          setResults(found);
          setSearchFailed(false);
        })
        // Un fallo no es «sin resultados»: se dice, y se conserva lo que ya hubiera.
        .catch(() => current && setSearchFailed(true));
    }, SEARCH_DELAY_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [q]);
  const load = useCallback(
    (cursor: string | null) => discoveryApi.explore(interest, cursor),
    [interest],
  );
  return (
    <Screen header={<ScreenHeader title={t('social.explore')} leading={<BackButton />} />}>
      <TextField
        label={t('social.exploreSearch')}
        value={query}
        onChangeText={setQuery}
        autoCapitalize="none"
      />
      {q && searchFailed ? <Text tone="danger">{t('social.loadFailed')}</Text> : null}
      {q ? (
        results ? (
          <SearchResults results={results} />
        ) : null
      ) : (
        <>
          <ScrollView
            horizontal
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: space[2] }}
          >
            <Chip
              label={t('social.forYou')}
              selected={!interest}
              onPress={() => setInterest(null)}
            />
            {INTEREST_KEYS.map((key) => (
              <Chip
                key={key}
                label={t(`social.interests.${key}`)}
                selected={interest === key}
                onPress={() => setInterest(key)}
              />
            ))}
          </ScrollView>
          <PostList
            key={interest ?? 'para-ti'}
            grid
            load={load}
            empty={{ title: t('social.emptyExplore'), text: t('social.emptyExploreText') }}
          />
        </>
      )}
    </Screen>
  );
}
