import { ORDER_NOTE_MAX, ORDER_QUANTITY_MAX, type Dish, type Restaurant } from '@lumen/contracts';
import { Badge, Button, Sheet, Text, TextField, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useEuros } from '@/purchases/useEuros';
import { QuantityStepper } from '@/shell/QuantityStepper';
import { canAddLine, setLine, useCart } from './cartStore';
import { OwnVenue } from './OwnVenue';
import { useAllergenNames, useOpening } from './texts';

/**
 * Un plato antes de añadirlo (m-com-plato; COM-23): los alérgenos van siempre, también cuando no
 * hay ninguno declarado, y aparte lo que puede llevar por trazas.
 */
export function DishSheet({
  dish,
  restaurant,
  onClose,
  onAdded,
}: {
  dish: Dish;
  /** Cerrado, o siendo de quien mira, la carta se puede leer, pero no pedir. */
  restaurant: Pick<Restaurant, 'id' | 'open' | 'opensAt' | 'closesAt' | 'mine'>;
  onClose: () => void;
  /** Tras ponerlo en el carrito, ya con la hoja cerrada. */
  onAdded?: () => void;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const opening = useOpening();
  const { id: restaurantId } = restaurant;
  const cart = useCart();
  const current =
    cart.restaurantId === restaurantId ? cart.lines.find((l) => l.dishId === dish.id) : undefined;
  const [quantity, setQuantity] = useState(current?.quantity ?? 1);
  const [note, setNote] = useState(current?.note ?? '');
  const other = cart.restaurantId !== null && cart.restaurantId !== restaurantId;
  const orderable = !restaurant.mine && restaurant.open;
  const names = useAllergenNames();
  const add = () => {
    setLine(restaurantId, {
      dishId: dish.id,
      name: dish.name,
      quantity,
      note: note.trim(),
    });
    onClose();
    onAdded?.();
  };
  const label = current
    ? t(quantity ? 'comida.update' : 'comida.remove')
    : t('comida.add', { amount: euros(dish.priceCents * quantity) });
  return (
    <Sheet
      visible
      title={dish.name}
      onClose={onClose}
      // Al pie: con muchos alérgenos, abajo del todo no se vería.
      footer={
        orderable ? (
          <Button
            label={label}
            block
            onPress={canAddLine(cart, restaurantId, dish.id) ? add : undefined}
          />
        ) : undefined
      }
    >
      <Text tone="inkMuted">{dish.description}</Text>
      {dish.diets.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {dish.diets.map((diet) => (
            <Badge key={diet} label={t(`comida.diet.${diet}`)} />
          ))}
        </View>
      ) : null}
      <View style={{ gap: space[1] }}>
        <Text variant="label">{t('comida.allergens')}</Text>
        <Text variant="bodySm">
          {dish.allergens.length ? names(dish.allergens) : t('comida.noAllergens')}
        </Text>
        {dish.traces.length ? (
          <Text variant="bodySm" tone="inkMuted">
            {t('comida.traces', { list: names(dish.traces) })}
          </Text>
        ) : null}
      </View>
      {restaurant.mine ? (
        <OwnVenue id={restaurantId} onLeave={onClose} />
      ) : orderable ? (
        <>
          <TextField
            label={t('comida.kitchenNote')}
            help={t('comida.kitchenNoteHelp')}
            value={note}
            onChangeText={setNote}
            maxLength={ORDER_NOTE_MAX}
          />
          <View style={{ alignItems: 'center' }}>
            <QuantityStepper
              max={ORDER_QUANTITY_MAX}
              name={dish.name}
              value={quantity}
              min={current ? 0 : 1}
              onChange={setQuantity}
            />
          </View>
          {other ? (
            <Text variant="bodySm" tone="inkMuted" align="center">
              {t('comida.otherRestaurant')}
            </Text>
          ) : null}
        </>
      ) : (
        <Text variant="bodySm" tone="inkMuted" align="center">
          {t('comida.closedNow', { state: opening(restaurant) })}
        </Text>
      )}
    </Sheet>
  );
}
