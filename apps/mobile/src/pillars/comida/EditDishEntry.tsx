import type { OwnedDish } from '@lumen/contracts';
import { ListItem, Sheet } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useEuros } from '@/purchases/useEuros';

/** «Editar un plato» en el panel: se elige cuál en una hoja y se abre su formulario (COM-28). */
export function EditDishEntry({
  restaurantId,
  dishes,
}: {
  restaurantId: string;
  dishes: OwnedDish[];
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const [picking, setPicking] = useState(false);
  const edit = (dishId: string) => {
    setPicking(false);
    router.push({ pathname: '/comida/plato/[id]', params: { id: restaurantId, plato: dishId } });
  };
  return (
    <>
      <ListItem
        icon="editar"
        title={t('comida.owner.editDishPick')}
        subtitle={t('comida.owner.editDishPickText')}
        chevron
        last
        onPress={() => setPicking(true)}
      />
      {picking ? (
        <Sheet visible title={t('comida.owner.editDishPick')} onClose={() => setPicking(false)}>
          <View>
            {dishes.map((dish, i) => (
              <ListItem
                key={dish.id}
                title={dish.name}
                subtitle={`${dish.section} · ${euros(dish.priceCents)}`}
                chevron
                last={i === dishes.length - 1}
                onPress={() => edit(dish.id)}
              />
            ))}
          </View>
        </Sheet>
      ) : null}
    </>
  );
}
