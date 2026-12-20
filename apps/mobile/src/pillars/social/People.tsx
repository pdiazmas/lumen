import type { SocialPerson } from '@lumen/contracts';
import {
  Avatar,
  Button,
  EmptyState,
  ListItem,
  ModeSwitcher,
  Text,
  TextField,
  space,
} from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useSession } from '@/state/session';
import { socialApi, type PeopleList } from './api';
import { FollowButton } from './FollowButton';
import { nameOf } from './ProfileHeader';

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
  const act = useAction(async (run: () => Promise<void>) => {
    await run();
    onDone();
  });
  const button = (label: string, run: () => Promise<void>) => (
    <Button
      label={label}
      variant="secondary"
      small
      onPress={act.busy ? undefined : () => void act.run(run)}
    />
  );
  if (list === 'solicitudes') {
    return (
      <View style={{ flexDirection: 'row', gap: space[1] }}>
        {button(t('social.accept'), () => socialApi.accept(person.accountId))}
        {button(t('social.decline'), () => socialApi.decline(person.accountId))}
      </View>
    );
  }
  if (own && list === 'seguidores') {
    return button(t('social.remove'), () => socialApi.removeFollower(person.accountId));
  }
  if (person.accountId === useSession.getState().account?.id) return null;
  return <FollowButton accountId={person.accountId} state={person.following} />;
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
  const [people, setPeople] = useState<SocialPerson[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState('');
  const fetchPage = useCallback(
    async (cursor: string | null) => {
      const page = await socialApi.people(accountId, list, cursor);
      setPeople((current) => (cursor ? [...current, ...page.people] : page.people));
      setNext(page.next);
      setLoaded(true);
    },
    [accountId, list],
  );
  const load = useAction(fetchPage);
  const { run } = load;
  const reload = useCallback(() => void run(null), [run]);
  useEffect(reload, [reload]);

  const q = query.trim().toLowerCase().replace(/^@/, '');
  const shown = people.filter(
    (p) => p.username.includes(q) || (p.displayName ?? '').toLowerCase().includes(q),
  );
  return (
    <>
      <TextField
        label={t('social.search')}
        value={query}
        onChangeText={setQuery}
        autoCapitalize="none"
      />
      {load.error && !loaded ? <Text tone="danger">{t('social.loadFailed')}</Text> : null}
      {loaded && !people.length ? <EmptyState icon="social" title={t(EMPTY[list])} /> : null}
      <View>
        {shown.map((p, i) => (
          <ListItem
            key={p.accountId}
            leading={<Avatar name={nameOf(p)} verified={p.verified} />}
            title={nameOf(p)}
            subtitle={`@${p.username}`}
            last={i === shown.length - 1}
            onPress={() =>
              router.push({ pathname: '/social/perfil/[usuario]', params: { usuario: p.username } })
            }
            trailing={<RowAction person={p} list={list} own={own} onDone={reload} />}
          />
        ))}
      </View>
      {next ? (
        <Button
          label={t('social.loadMore')}
          variant="ghost"
          onPress={load.busy ? undefined : () => void load.run(next)}
        />
      ) : null}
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
