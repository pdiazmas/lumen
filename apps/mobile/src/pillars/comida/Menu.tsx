import { FOOD_SEARCH_MAX, type OwnedDish } from '@lumen/contracts';
import { Button, EmptyState, IconButton, StatusText, Switch, Text, TextField } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { plainText } from '@/shell/plainText';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { comidaApi } from './api';

/** Con menos platos se ven todos de un vistazo. */
const SEARCH_FROM = 9;

const SALE_ERRORS = { CONFLICT: 'comida.owner.menuFull' };

/** Un plato: a la venta o agotado, y su ficha. Cada uno se guarda por su cuenta. */
function DishRow({
  dish,
  onEdit,
  reload,
}: {
  dish: OwnedDish;
  onEdit: () => void;
  reload: () => Promise<void>;
}) {
  const { t } = useTranslation();
  const euros = useEuros();
  const save = useAction(async (available: boolean) => {
    await comidaApi.setDishAvailable(dish.id, available);
    await reload();
  }, SALE_ERRORS);
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <IconButton
          icon="editar"
          label={t('comida.owner.editOne', { name: dish.name })}
          onPress={onEdit}
        />
        <View style={{ flex: 1 }}>
          <Switch
            label={dish.name}
            description={[
              euros(dish.priceCents),
              t(dish.available ? 'comida.owner.onSale' : 'comida.owner.offSale'),
            ].join(' · ')}
            value={dish.available}
            disabled={save.busy}
            onChange={(available) => void save.run(available)}
          />
        </View>
      </View>
      <StatusText message={save.error} />
    </>
  );
}

/** Los platos por secciones, en el orden de la carta. */
function bySection(dishes: OwnedDish[]) {
  const sections = new Map<string, OwnedDish[]>();
  for (const dish of dishes)
    sections.set(dish.section, [...(sections.get(dish.section) ?? []), dish]);
  return [...sections];
}

/**
 * La carta de un restaurante propio (COM-28): agotar un plato, corregirlo o añadir otro. Va aparte del
 * panel, que se mueve solo con cada pedido: el dedo caería en otro plato (R6A-05).
 */
export default function Menu() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, failed, missing, reload } = useFocusedResource(
    useCallback(() => comidaApi.panel(id), [id]),
  );
  const [query, setQuery] = useState('');
  const dishes = data?.dishes ?? [];
  const wanted = plainText(query.trim());
  const found = dishes.filter(({ name }) => plainText(name).includes(wanted));
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      stale={failed && !!data}
      loading={!data && !failed}
      missing={missing}
      header={<ScreenHeader title={t('comida.owner.menu')} leading={<BackButton />} />}
      footer={
        <Button
          label={t('comida.owner.addDish')}
          icon="anadir"
          variant="primary"
          block
          onPress={() => router.push({ pathname: '/comida/plato/[id]', params: { id } })}
        />
      }
    >
      {dishes.length >= SEARCH_FROM ? (
        <TextField
          label={t('comida.owner.findDish')}
          search
          value={query}
          onChangeText={setQuery}
          autoCorrect={false}
          maxLength={FOOD_SEARCH_MAX}
        />
      ) : null}
      {bySection(found).map(([section, items]) => (
        <ListSection key={section} title={section}>
          {items.map((dish) => (
            <DishRow
              key={dish.id}
              dish={dish}
              reload={reload}
              onEdit={() =>
                router.push({ pathname: '/comida/plato/[id]', params: { id, plato: dish.id } })
              }
            />
          ))}
        </ListSection>
      ))}
      {data && !dishes.length ? (
        <EmptyState
          icon="comida"
          title={t('comida.owner.emptyMenu')}
          text={t('comida.owner.emptyMenuText')}
        />
      ) : null}
      {dishes.length && !found.length ? (
        <Text tone="inkMuted">{t('comida.owner.noDish')}</Text>
      ) : null}
    </Screen>
  );
}
