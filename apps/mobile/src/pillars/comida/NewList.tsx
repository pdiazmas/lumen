import { FOOD_LIST_NAME_MAX, FoodListInputSchema } from '@lumen/contracts';
import { Button, Text, TextField, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { comidaApi } from './api';

/** Nombre y botón para crear una lista; avisa cuando ya existe para volver a cargar. */
export function NewList({ onCreated }: { onCreated: () => Promise<unknown> }) {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const input = FoodListInputSchema.safeParse({ name });
  const create = useAction(async () => {
    if (!input.success) return;
    await comidaApi.createList(input.data.name);
    setName('');
    await onCreated();
  });
  return (
    <View style={{ gap: space[3] }}>
      <TextField
        label={t('comida.lists.name')}
        value={name}
        onChangeText={setName}
        maxLength={FOOD_LIST_NAME_MAX}
      />
      {create.error ? <Text tone="danger">{create.error}</Text> : null}
      <Button
        label={t('comida.lists.create')}
        variant="secondary"
        loading={create.busy}
        onPress={input.success ? () => void create.run() : undefined}
      />
    </View>
  );
}
