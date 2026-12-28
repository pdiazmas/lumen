import type { PublicProfile } from '@lumen/contracts';
import { Button, EmptyState, ListItem, Text, TextField, space, StatusText } from '@lumen/ui';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { LoadError } from '@/shell/LoadError';
import { Loading } from '@/shell/Loading';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useSession } from '@/state/session';
import { PersonAvatar } from './PersonAvatar';
import { socialApi } from './api';
import { leave } from './navigation';
import { nameOf } from './profileName';
import { usePeople } from './usePeople';

function People({
  title,
  people,
  selected,
  onToggle,
}: {
  title: string;
  people: PublicProfile[];
  selected: Set<string>;
  onToggle: (p: PublicProfile) => void;
}) {
  const { t } = useTranslation();
  if (!people.length) return null;
  return (
    <ListSection title={title}>
      <View>
        {people.map((p, i) => {
          const on = selected.has(p.accountId);
          return (
            <ListItem
              key={p.accountId}
              leading={<PersonAvatar person={p} />}
              title={nameOf(p)}
              subtitle={
                on
                  ? t('social.removeFriend', { name: nameOf(p) })
                  : t('social.addFriend', { name: nameOf(p) })
              }
              selected={on}
              last={i === people.length - 1}
              onPress={() => onToggle(p)}
            />
          );
        })}
      </View>
    </ListSection>
  );
}

/** Mejores amigos (m-soc-mejores-amigos, SOC-03): solo su dueño ve la lista. */
export default function BestFriends() {
  const { t } = useTranslation();
  const { data, failed, reload } = useResource(socialApi.bestFriends);
  const [list, setList] = useState<PublicProfile[]>([]);
  const [query, setQuery] = useState('');
  useEffect(() => {
    if (data) setList(data.friends);
  }, [data]);
  const selected = new Set(list.map((p) => p.accountId));
  const toggle = (p: PublicProfile) =>
    setList((current) =>
      current.some((c) => c.accountId === p.accountId)
        ? current.filter((c) => c.accountId !== p.accountId)
        : [...current, p],
    );
  const save = useAction(async () => {
    await socialApi.setBestFriends(list.map((p) => p.accountId));
    leave();
  });
  // Al buscar se mira entre toda la gente que sigues, no solo entre las sugerencias.
  const me = useSession((s) => s.account?.id ?? '');
  const searching = !!query.trim();
  const { items, loaded, failed: searchFailed, reload: retry } = usePeople(me, 'seguidos', query);
  const known = [...(data?.friends ?? []), ...(data?.suggestions ?? [])];
  const suggestions = known.filter((p) => !selected.has(p.accountId));
  return (
    <Screen
      failed={failed && !data}
      loading={!data && !failed}
      onRefresh={reload}
      header={<ScreenHeader title={t('social.bestFriends')} leading={<BackButton />} />}
      footer={
        <View style={{ gap: space[2] }}>
          <StatusText message={save.error ? t('social.saveFailed') : null} />
          <Button
            label={t('social.save')}
            block
            loading={save.busy}
            onPress={data && !save.busy ? () => void save.run() : undefined}
          />
        </View>
      }
    >
      <Text tone="inkMuted">{t('social.bestFriendsText')}</Text>
      <TextField
        label={t('social.search')}
        search
        value={query}
        onChangeText={setQuery}
        autoCapitalize="none"
        maxLength={40}
      />
      {searching ? (
        <>
          {searchFailed ? <LoadError onRetry={retry} /> : null}
          {!loaded && !searchFailed ? <Loading /> : null}
          {loaded && !items.length ? <Text tone="inkMuted">{t('social.noResults')}</Text> : null}
          <People
            title={t('social.following')}
            people={items}
            selected={selected}
            onToggle={toggle}
          />
        </>
      ) : (
        <>
          {data && !known.length ? (
            <EmptyState
              icon="perfil"
              title={t('social.noFollowingMine')}
              text={t('social.bestFriendsEmpty')}
              action={
                <Button
                  label={t('social.explore')}
                  variant="secondary"
                  onPress={() => router.push('/social/explorar')}
                />
              }
            />
          ) : null}
          <People
            title={t('social.inList', { count: list.length })}
            people={list}
            selected={selected}
            onToggle={toggle}
          />
          <People
            title={t('social.suggested')}
            people={suggestions}
            selected={selected}
            onToggle={toggle}
          />
        </>
      )}
    </Screen>
  );
}
