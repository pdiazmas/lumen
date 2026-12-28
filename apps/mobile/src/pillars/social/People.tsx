import type { SocialPerson } from '@lumen/contracts';
import { Button, EmptyState, ModeSwitcher, Text, TextField, space } from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { PersonRow } from './PersonRow';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { useNotedAction } from '@/shell/FailureNote';
import { LoadError } from '@/shell/LoadError';
import { LoadMore } from '@/shell/LoadMore';
import { Loading } from '@/shell/Loading';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useSession } from '@/state/session';
import { socialApi, type PeopleList } from './api';
import { FollowButton } from './FollowButton';
import { openProfile } from './navigation';
import { nameOf } from './profileName';
import { usePeople } from './usePeople';

const TITLES: Record<PeopleList, string> = {
  seguidores: 'social.followers',
  seguidos: 'social.following',
  solicitudes: 'social.requests',
};
const EMPTY: Record<PeopleList, string> = {
  seguidores: 'social.noFollowers',
  seguidos: 'social.noFollowing',
  solicitudes: 'social.noRequests',
};

/** Lo que se puede hacer con cada persona según la lista. */
function RowAction({
  person,
  list,
  own,
  onDone,
}: {
  person: SocialPerson;
  list: PeopleList;
  own: boolean;
  onDone: () => void;
}) {
  const { t } = useTranslation();
  const act = useNotedAction(async (run: () => Promise<void>) => {
    await run();
    onDone();
  });
  const name = nameOf(person);
  const [removing, setRemoving] = useState(false);
  const button = (label: string, run: () => Promise<void>, main = false) => (
    <Button
      label={label}
      accessibilityLabel={`${label}, ${name}`}
      variant={main ? 'solid' : 'secondary'}
      small
      onPress={act.busy ? undefined : () => void act.run(run)}
    />
  );
  if (list === 'solicitudes') {
    return (
      <View style={{ flexDirection: 'row', gap: space[1] }}>
        {button(t('social.accept'), () => socialApi.accept(person.accountId), true)}
        {button(t('social.decline'), () => socialApi.decline(person.accountId))}
      </View>
    );
  }
  if (own && list === 'seguidores') {
    return (
      <>
        <Button
          label={t('social.remove')}
          accessibilityLabel={`${t('social.remove')}, ${name}`}
          variant="secondary"
          small
          onPress={() => setRemoving(true)}
        />
        {removing ? (
          <ConfirmSheet
            title={t('social.removeFollowerTitle', { name })}
            text={t('social.removeFollowerText')}
            confirmLabel={t('social.remove')}
            onConfirm={async () => {
              await socialApi.removeFollower(person.accountId);
              onDone();
            }}
            onClose={() => setRemoving(false)}
          />
        ) : null}
      </>
    );
  }
  if (person.accountId === useSession.getState().account?.id) return null;
  return (
    <FollowButton
      accountId={person.accountId}
      state={person.following}
      name={name}
      isPrivate={person.private}
    />
  );
}

function PeopleTab({
  accountId,
  list,
  own,
}: {
  accountId: string;
  list: PeopleList;
  own: boolean;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const paged = usePeople(accountId, list, query);
  const { items: people, setItems, loaded, failed, reload } = paged;
  const removed = (id: string) => setItems((current) => current.filter((p) => p.accountId !== id));
  return (
    <>
      {/* Las solicitudes se atienden una a una: no se buscan. */}
      {list === 'solicitudes' ? null : (
        <TextField
          label={t('social.search')}
          search
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
          maxLength={40}
        />
      )}
      {failed ? <LoadError onRetry={reload} /> : null}
      {!loaded && !failed ? <Loading /> : null}
      {loaded && !people.length ? (
        query.trim() ? (
          <Text tone="inkMuted">{t('social.noResults')}</Text>
        ) : (
          <EmptyState
            icon="perfil"
            title={t(own && list === 'seguidos' ? 'social.noFollowingMine' : EMPTY[list])}
          />
        )
      ) : null}
      <View>
        {people.map((p, i) => (
          <PersonRow
            key={p.accountId}
            person={p}
            last={i === people.length - 1}
            onPress={() => openProfile(p.username)}
            trailing={
              <RowAction person={p} list={list} own={own} onDone={() => removed(p.accountId)} />
            }
          />
        ))}
      </View>
      <LoadMore {...paged} />
    </>
  );
}

/** Seguidores, seguidos y solicitudes (m-soc-seguidores, SOC-02). */
export default function People() {
  const { t } = useTranslation();
  const params = useLocalSearchParams<{ id?: string; lista?: string }>();
  const accountId = params.id ?? '';
  const own = accountId === useSession((s) => s.account?.id);
  const lists: PeopleList[] = own
    ? ['seguidores', 'seguidos', 'solicitudes']
    : ['seguidores', 'seguidos'];
  const initial = lists.find((l) => l === params.lista) ?? 'seguidores';
  const [list, setList] = useState<PeopleList>(initial);
  return (
    <Screen header={<ScreenHeader title={t(TITLES[list])} leading={<BackButton />} />}>
      <ModeSwitcher
        modes={lists.map((key) => ({ key, label: t(TITLES[key]) }))}
        active={list}
        onChange={(key) => setList(key as PeopleList)}
      />
      <PeopleTab key={list} accountId={accountId} list={list} own={own} />
    </Screen>
  );
}
