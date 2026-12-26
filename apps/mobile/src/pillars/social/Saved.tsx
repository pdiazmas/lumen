import type { Collection } from '@lumen/contracts';
import {
  Button,
  Chip,
  EmptyState,
  IconButton,
  Sheet,
  Text,
  TextField,
  space,
  useTheme,
} from '@lumen/ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useStepBack } from '@/shell/useStepBack';
import { postsApi } from './api';
import { MediaImage } from './MediaImage';
import { PostList } from './PostList';
import { useFocusedResource } from '@/api/useFocusedResource';
import { HorizontalRow } from '@/shell/HorizontalRow';

/** Guardado: «Todo» y colecciones, con buscador y colección nueva (m-soc-guardados, SOC-17). */
export default function Saved() {
  const { t } = useTranslation();
  const { data, failed, reload } = useFocusedResource(postsApi.saved);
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
    setAdding(false);
    await reload();
  });
  const q = query.trim().toLowerCase();
  const { skin } = useTheme();
  const [opened, setOpened] = useState(false);
  const close = () => setOpened(false);
  useStepBack(opened, close);
  const [adding, setAdding] = useState(false);
  const collections = (data?.collections ?? []).filter((c) => c.name.toLowerCase().includes(q));
  const form = (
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
  );
  const posts = (
    <PostList key={selected ?? 'todo'} grid load={load} empty={{ title: t('social.noSaved') }} />
  );
  if (skin) {
    const all = { id: null, name: t('social.all'), ...(data?.all ?? { count: 0, cover: null }) };
    const open = (id: string | null) => {
      setSelected(id);
      setOpened(true);
    };
    const current = collections.find((c) => c.id === selected)?.name ?? t('social.all');
    // Primero las colecciones en dos columnas; al tocar una, sus publicaciones en rejilla.
    return opened ? (
      <Screen
        tight
        header={<ScreenHeader title={current} leading={<BackButton onPress={close} />} />}
      >
        {posts}
      </Screen>
    ) : (
      <Screen
        onRefresh={reload}
        failed={failed && !data}
        loading={!data && !failed}
        header={
          <ScreenHeader
            title={t('social.saved')}
            leading={<BackButton />}
            actions={
              <IconButton
                icon="anadir"
                label={t('social.newCollection')}
                onPress={() => setAdding(true)}
              />
            }
          />
        }
      >
        {adding ? (
          <Sheet visible title={t('social.newCollection')} onClose={() => setAdding(false)}>
            <View style={{ gap: space[3] }}>{form}</View>
          </Sheet>
        ) : null}
        {!data ? null : !all.count && !data.collections.length ? (
          <EmptyState icon="guardar" title={t('social.noSaved')} />
        ) : (
          <View
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              justifyContent: 'space-between',
              rowGap: space[4],
            }}
          >
            {[all, ...collections].map((c) => (
              <CollectionTile key={c.id ?? 'todo'} collection={c} onPress={() => open(c.id)} />
            ))}
          </View>
        )}
      </Screen>
    );
  }
  return (
    <Screen
      header={<ScreenHeader title={t('social.saved')} leading={<BackButton />} />}
      footer={form}
    >
      <TextField label={t('social.searchSaved')} search value={query} onChangeText={setQuery} />
      <HorizontalRow>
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
      </HorizontalRow>
      {posts}
    </Screen>
  );
}

/** Una colección en la rejilla de guardados: portada cuadrada, nombre y cuántas hay. */
function CollectionTile({
  collection,
  onPress,
}: {
  collection: Pick<Collection, 'name' | 'count' | 'cover'>;
  onPress: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('social.collectionCount', collection)}
      onPress={onPress}
      style={{ width: '48%', gap: space[1] }}
    >
      <View
        style={{
          aspectRatio: 1,
          borderRadius: 12,
          overflow: 'hidden',
          backgroundColor: colors.surface1,
        }}
      >
        {collection.cover ? <MediaImage id={collection.cover} poster style={{ flex: 1 }} /> : null}
      </View>
      <Text variant="label">{collection.name}</Text>
      <Text variant="caption" tone="inkMuted">
        {String(collection.count)}
      </Text>
    </Pressable>
  );
}
