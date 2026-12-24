import { INTERESTS, LOCATION_MAX, type ExploreSearch, type Interest } from '@lumen/contracts';
import { Button, Chip, EmptyState, ListItem, Text, TextField, space, useTheme } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ErrorText } from '@/shell/ErrorText';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { Loading } from '@/shell/Loading';
import { useDebounced } from '@/shell/useDebounced';
import { openProfile } from './navigation';
import { PersonAvatar } from './PersonAvatar';
import { discoveryApi } from './api';
import { PostList } from './PostList';
import { nameOf } from './profileName';
import { HorizontalRow } from '@/shell/HorizontalRow';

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
      open: () => openProfile(a.username),
    })),
    ...results.tags.map((tag) => ({
      key: `t-${tag.tag}`,
      icon: 'tag' as const,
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
  const search = useDebounced(q);
  useEffect(() => {
    if (!search) return setResults(null);
    let current = true;
    discoveryApi
      .search(search)
      .then((found) => {
        if (!current) return;
        setResults(found);
        setSearchFailed(false);
      })
      // Un fallo no es «sin resultados»: se dice, y se conserva lo que ya hubiera.
      .catch(() => current && setSearchFailed(true));
    return () => {
      current = false;
    };
  }, [search]);
  const load = useCallback(
    (cursor: string | null) => discoveryApi.explore(interest, cursor),
    [interest],
  );
  const { colors } = useTheme();
  const chips = (
    <HorizontalRow>
      <Chip label={t('social.forYou')} selected={!interest} onPress={() => setInterest(null)} />
      {INTEREST_KEYS.map((key) => (
        <Chip
          key={key}
          label={t(`social.interests.${key}`)}
          selected={interest === key}
          onPress={() => setInterest(key)}
        />
      ))}
    </HorizontalRow>
  );
  return (
    <Screen tight header={<ScreenHeader title={t('social.explore')} plain />}>
      {/* El buscador y las categorías van bajo el título y las pestañas de Social. */}
      <View
        style={{
          paddingTop: 10,
          paddingBottom: space[2],
          gap: 10,
          borderBottomWidth: StyleSheet.hairlineWidth,
          borderBottomColor: q ? colors.border : colors.surface0,
        }}
      >
        <TextField
          label={t('social.exploreSearch')}
          search
          value={query}
          onChangeText={setQuery}
          maxLength={LOCATION_MAX}
          autoCapitalize="none"
        />
        {q ? null : chips}
      </View>
      {q && searchFailed ? <ErrorText>{t('social.loadFailed')}</ErrorText> : null}
      {q ? (
        results ? (
          <SearchResults results={results} />
        ) : searchFailed ? null : (
          <Loading />
        )
      ) : (
        <PostList
          key={interest ?? 'para-ti'}
          grid
          load={load}
          empty={
            interest ? (
              <EmptyState
                icon="galeria"
                title={t('social.emptyInterest', { name: t(`social.interests.${interest}`) })}
                text={t('social.emptyInterestText')}
                action={<Button label={t('social.forYou')} onPress={() => setInterest(null)} />}
              />
            ) : (
              { title: t('social.emptyExplore'), text: t('social.emptyExploreText') }
            )
          }
        />
      )}
    </Screen>
  );
}
