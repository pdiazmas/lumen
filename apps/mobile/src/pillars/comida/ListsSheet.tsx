import type { FoodList } from '@lumen/contracts';
import { Checkbox, Sheet, StatusText, Text, announce } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { comidaApi } from './api';
import { NewList } from './NewList';

/** Cada lista se guarda por su cuenta: marcar dos seguidas no pierde la segunda. */
function ListCheck({
  list,
  restaurantId,
  reload,
}: {
  list: FoodList;
  restaurantId: string;
  reload: () => Promise<void>;
}) {
  const mark = useAction(async (on: boolean) => {
    try {
      await comidaApi.setInList(list.id, restaurantId, on);
    } finally {
      await reload();
    }
  });
  return (
    <>
      <Checkbox
        label={list.name}
        value={list.restaurantIds.includes(restaurantId)}
        onChange={(on) => void mark.run(on)}
      />
      <StatusText message={mark.error} />
    </>
  );
}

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
  return (
    <Sheet visible title={t('comida.lists.saveTo')} onClose={onClose}>
      <StatusText message={failed ? t('comida.loadFailed') : null} />
      {data?.lists.length ? (
        <View>
          {data.lists.map((list) => (
            <ListCheck key={list.id} list={list} restaurantId={restaurantId} reload={reload} />
          ))}
        </View>
      ) : null}
      {data && !data.lists.length ? (
        <Text tone="inkMuted">{t('comida.lists.emptyText')}</Text>
      ) : null}
      {/* Se crea desde este restaurante: nace con él dentro. */}
      <NewList
        onCreated={async (listId, name) => {
          try {
            await comidaApi.setInList(listId, restaurantId, true);
            announce(t('comida.lists.savedIn', { name }));
          } finally {
            await reload();
          }
        }}
      />
    </Sheet>
  );
}
