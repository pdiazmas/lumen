import { Checkbox, Sheet, Text } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { comidaApi } from './api';
import { NewList } from './NewList';

/** En qué listas mías está este restaurante (COM-07): se marca y desmarca aquí mismo. */
export function ListsSheet({
  restaurantId,
  onClose,
}: {
  restaurantId: string;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { data, failed, reload } = useResource(comidaApi.lists);
  const mark = useAction(async (listId: string, on: boolean) => {
    try {
      await comidaApi.setInList(listId, restaurantId, on);
    } finally {
      await reload();
    }
  });
  return (
    <Sheet visible title={t('comida.lists.saveTo')} onClose={onClose}>
      {failed ? <Text tone="danger">{t('comida.loadFailed')}</Text> : null}
      {data?.lists.length ? (
        <View>
          {data.lists.map((list) => (
            <Checkbox
              key={list.id}
              label={list.name}
              value={list.restaurantIds.includes(restaurantId)}
              onChange={(on) => void mark.run(list.id, on)}
            />
          ))}
        </View>
      ) : null}
      {data && !data.lists.length ? (
        <Text tone="inkMuted">{t('comida.lists.emptyText')}</Text>
      ) : null}
      {mark.error ? <Text tone="danger">{mark.error}</Text> : null}
      <NewList onCreated={reload} />
    </Sheet>
  );
}
