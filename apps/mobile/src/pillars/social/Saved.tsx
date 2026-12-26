import { COLLECTION_NAME_MAX, type Collection } from '@lumen/contracts';
import {
  Button,
  EmptyState,
  Icon,
  IconButton,
  Sheet,
  Text,
  TextField,
  space,
  useTheme,
  StatusText,
} from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useFocusedResource } from '@/api/useFocusedResource';
import { unlessGone } from '@/api/unlessGone';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { postsApi } from './api';
import { MediaImage } from './MediaImage';
import { leave } from './navigation';
import { PostList } from './PostList';

/** «Todo» en el enlace: el resto son ids de colección. */
const ALL = 'todo';
/** Con pocas colecciones se ven todas de un vistazo: el buscador solo estorbaría. */
const SEARCH_FROM = 8;

/** Guardado (m-soc-guardados, SOC-17): las colecciones y, con `coleccion`, lo que hay en una. */
export default function Saved() {
  const { coleccion } = useLocalSearchParams<{ coleccion?: string }>();
  return coleccion ? (
    <CollectionPosts id={coleccion === ALL ? null : coleccion} />
  ) : (
    <Collections />
  );
}

/** Nombre de una colección, nueva o ya creada. */
function CollectionNameSheet({
  title,
  initial = '',
  save,
  onClose,
}: {
  title: string;
  initial?: string;
  save: (name: string) => Promise<unknown>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(initial);
  const saving = useAction(async () => {
    await save(name.trim());
    onClose();
  });
  return (
    <Sheet visible title={title} onClose={onClose}>
      <View style={{ gap: space[3] }}>
        <TextField
          label={t('social.collectionName')}
          value={name}
          onChangeText={setName}
          maxLength={COLLECTION_NAME_MAX}
        />
        <StatusText message={saving.error} />
        <Button
          label={initial ? t('social.save') : title}
          block
          disabled={!name.trim() || name.trim() === initial}
          loading={saving.busy}
          onPress={() => void saving.run()}
        />
      </View>
    </Sheet>
  );
}

/** «Todo» y las colecciones, en dos columnas. */
function Collections() {
  const { t } = useTranslation();
  const { data, failed, reload } = useFocusedResource(postsApi.saved);
  const [query, setQuery] = useState('');
  const [adding, setAdding] = useState(false);
  const q = query.trim().toLowerCase();
  const collections = data?.collections ?? [];
  const tiles = [
    { id: ALL, name: t('social.all'), ...(data?.all ?? { count: 0, cover: null }) },
    ...collections,
  ].filter((c) => c.name.toLowerCase().includes(q));
  return (
    <Screen
      loading={!data && !failed}
      failed={failed && !data}
      onRefresh={reload}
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
        <CollectionNameSheet
          title={t('social.newCollection')}
          onClose={() => setAdding(false)}
          save={async (name) => {
            await postsApi.createCollection(name);
            await reload();
          }}
        />
      ) : null}
      {collections.length >= SEARCH_FROM ? (
        <TextField label={t('social.searchSaved')} search value={query} onChangeText={setQuery} />
      ) : null}
      {data && !data.all.count && !collections.length ? (
        <EmptyState
          icon="guardar"
          title={t('social.noSaved')}
          text={t('social.noSavedText')}
          action={
            <Button
              label={t('social.explore')}
              variant="secondary"
              onPress={() => router.push('/social/explorar')}
            />
          }
        />
      ) : null}
      {data && (data.all.count || collections.length) ? (
        <View
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            rowGap: space[4],
          }}
        >
          {tiles.map((c) => (
            <CollectionTile
              key={c.id}
              collection={c}
              onPress={() =>
                router.push({ pathname: '/social/guardados', params: { coleccion: c.id } })
              }
            />
          ))}
        </View>
      ) : null}
    </Screen>
  );
}

/** Lo guardado en una colección, o todo. */
function CollectionPosts({ id }: { id: string | null }) {
  const { t } = useTranslation();
  const { data, reload } = useFocusedResource(postsApi.saved);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const load = useCallback((cursor: string | null) => postsApi.savedPosts(id, cursor), [id]);
  const name = id ? data?.collections.find((c) => c.id === id)?.name : t('social.all');
  return (
    <Screen
      tight
      header={
        <ScreenHeader
          title={name ?? t('social.saved')}
          leading={<BackButton />}
          actions={
            id && name ? (
              <>
                <IconButton
                  icon="editar"
                  label={t('social.renameCollection')}
                  onPress={() => setRenaming(true)}
                />
                <IconButton
                  icon="papelera"
                  label={t('social.deleteCollection')}
                  onPress={() => setDeleting(true)}
                />
              </>
            ) : null
          }
        />
      }
    >
      <PostList
        grid
        refreshOnFocus
        load={load}
        empty={{
          title: t('social.noSaved'),
          text: t(id ? 'social.emptyCollectionText' : 'social.noSavedText'),
        }}
      />
      {renaming && id && name ? (
        <CollectionNameSheet
          title={t('social.renameCollection')}
          initial={name}
          onClose={() => setRenaming(false)}
          save={async (next) => {
            await postsApi.renameCollection(id, next);
            await reload();
          }}
        />
      ) : null}
      {deleting && id ? (
        <ConfirmSheet
          title={t('social.deleteCollection')}
          text={t('social.deleteCollectionText')}
          danger
          onConfirm={async () => {
            await unlessGone(postsApi.deleteCollection(id));
            leave();
          }}
          onClose={() => setDeleting(false)}
        />
      ) : null}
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
          justifyContent: 'center',
        }}
      >
        {collection.cover ? (
          <MediaImage id={collection.cover} poster style={{ flex: 1 }} />
        ) : (
          <View style={{ alignSelf: 'center' }}>
            <Icon name="guardar" size={28} color={colors.inkSubtle} />
          </View>
        )}
      </View>
      <Text variant="label" numberOfLines={1}>
        {collection.name}
      </Text>
      <Text variant="caption" tone="inkMuted">
        {String(collection.count)}
      </Text>
    </Pressable>
  );
}
