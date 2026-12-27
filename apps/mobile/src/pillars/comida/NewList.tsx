import { FOOD_LIST_NAME_MAX, FoodListInputSchema } from '@lumen/contracts';
import { Button, StatusText, TextField, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { comidaApi } from './api';

/** Nombre y botón para crear una lista; avisa de cuál es cuando ya existe. */
export function NewList({
  onCreated,
}: {
  onCreated: (id: string, name: string) => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const input = FoodListInputSchema.safeParse({ name });
  const create = useAction(async () => {
    if (!input.success) return;
    const { lists } = await comidaApi.createList(input.data.name);
    setName('');
    // No hay dos con el mismo nombre.
    await onCreated(lists.find((list) => list.name === input.data.name)!.id, input.data.name);
  });
  return (
    <View style={{ gap: space[3] }}>
      <TextField
        label={t('comida.lists.name')}
        value={name}
        onChangeText={setName}
        maxLength={FOOD_LIST_NAME_MAX}
      />
      <StatusText message={create.error} />
      <Button
        label={t('comida.lists.create')}
        variant="secondary"
        loading={create.busy}
        onPress={input.success ? () => void create.run() : undefined}
      />
    </View>
  );
}
