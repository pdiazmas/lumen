import type { PublicProfile } from '@lumen/contracts';
import { Button, ListItem, Text, TextField, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { PersonAvatar } from './PersonAvatar';
import { socialApi } from './api';
import { nameOf } from './profileName';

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
    router.back();
  });
  const q = query.trim().toLowerCase().replace(/^@/, '');
  const matches = (p: PublicProfile) =>
    p.username.includes(q) || (p.displayName ?? '').toLowerCase().includes(q);
  const known = [...(data?.friends ?? []), ...(data?.suggestions ?? [])];
  const suggestions = known.filter((p) => !selected.has(p.accountId) && matches(p));
  return (
    <Screen
      failed={failed && !data}
      loading={!data && !failed}
      onRefresh={reload}
      header={<ScreenHeader title={t('social.bestFriends')} leading={<BackButton />} />}
      footer={
        <View style={{ gap: space[2] }}>
          {save.error ? <Text tone="danger">{t('social.saveFailed')}</Text> : null}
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
      />
      <People
        title={t('social.inList', { count: list.length })}
        people={list.filter(matches)}
        selected={selected}
        onToggle={toggle}
      />
      <People
        title={t('social.suggested')}
        people={suggestions}
        selected={selected}
        onToggle={toggle}
      />
    </Screen>
  );
}
