import { Button, Chip, TextField, space } from '@lumen/ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView } from 'react-native';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { postsApi } from './api';
import { PostList } from './PostList';
import { useFocusedResource } from '@/api/useFocusedResource';

/** Guardado: «Todo» y colecciones, con buscador y colección nueva (m-soc-guardados, SOC-17). */
export default function Saved() {
  const { t } = useTranslation();
  const { data, reload } = useFocusedResource(postsApi.saved);
  const [selected, setSelected] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [name, setName] = useState('');
  const load = useCallback(
    (cursor: string | null) => postsApi.savedPosts(selected, cursor),
    [selected],
  );
  const create = useAction(async () => {
    await postsApi.createCollection(name.trim());
    setName('');
    await reload();
  });
  const q = query.trim().toLowerCase();
  const collections = (data?.collections ?? []).filter((c) => c.name.toLowerCase().includes(q));
  return (
    <Screen
      header={<ScreenHeader title={t('social.saved')} leading={<BackButton />} />}
      footer={
        <>
          <TextField label={t('social.collectionName')} value={name} onChangeText={setName} />
          <Button
            label={t('social.newCollection')}
            variant="secondary"
            block
            disabled={!name.trim()}
            loading={create.busy}
            onPress={() => void create.run()}
          />
        </>
      }
    >
      <TextField label={t('social.searchSaved')} value={query} onChangeText={setQuery} />
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: space[2] }}
      >
        <Chip
          label={t('social.collectionCount', {
            name: t('social.all'),
            count: data?.all.count ?? 0,
          })}
          selected={selected === null}
          onPress={() => setSelected(null)}
        />
        {collections.map((c) => (
          <Chip
            key={c.id}
            label={t('social.collectionCount', { name: c.name, count: c.count })}
            selected={selected === c.id}
            onPress={() => setSelected(c.id)}
          />
        ))}
      </ScrollView>
      <PostList key={selected ?? 'todo'} grid load={load} empty={{ title: t('social.noSaved') }} />
    </Screen>
  );
}
