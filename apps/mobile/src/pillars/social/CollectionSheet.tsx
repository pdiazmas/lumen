import { COLLECTION_NAME_MAX } from '@lumen/contracts';
import { Button, ListItem, Sheet, TextField, space } from '@lumen/ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { ErrorText } from '@/shell/ErrorText';
import { postsApi } from './api';

/** Guardar en «Todo» o en una colección, o crear una nueva (m-soc-guardados, SOC-17). */
export function CollectionSheet({
  postId,
  onClose,
  onSaved,
}: {
  postId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t } = useTranslation();
  const { data } = useResource(postsApi.saved);
  const [name, setName] = useState('');
  const save = useAction(
    useCallback(
      async (collectionId: string | null) => {
        await postsApi.save(postId, collectionId);
        onSaved();
        onClose();
      },
      [postId, onSaved, onClose],
    ),
  );
  const create = useAction(
    useCallback(async () => {
      const collection = await postsApi.createCollection(name.trim());
      await save.run(collection.id);
    }, [name, save]),
  );
  const error = save.error ?? create.error;
  return (
    <Sheet visible title={t('social.saveTo')} onClose={onClose}>
      <View style={{ gap: space[3] }}>
        <View>
          <ListItem icon="guardar" title={t('social.all')} onPress={() => void save.run(null)} />
          {data?.collections.map((c, i) => (
            <ListItem
              key={c.id}
              icon="galeria"
              title={c.name}
              last={i === data.collections.length - 1}
              onPress={() => void save.run(c.id)}
            />
          ))}
        </View>
        <TextField
          label={t('social.collectionName')}
          value={name}
          onChangeText={setName}
          maxLength={COLLECTION_NAME_MAX}
        />
        {error ? <ErrorText>{error}</ErrorText> : null}
        <Button
          label={t('social.newCollection')}
          variant="secondary"
          block
          disabled={!name.trim()}
          loading={create.busy}
          onPress={() => void create.run()}
        />
      </View>
    </Sheet>
  );
}
