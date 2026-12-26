import {
  PRODUCT_NAME_MAX,
  PRODUCT_PHOTOS_MAX,
  PRODUCT_TEXT_MAX,
  PRODUCT_VARIANTS_MAX,
  ProductInputSchema,
  SHOP_CATEGORIES,
  type OwnProduct,
  type ShopCategory,
} from '@lumen/contracts';
import { Button, IconButton, Switch, Text, TextField, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { Choice } from '@/shell/Choice';
import { EditScreen } from '@/shell/EditScreen';
import { euroCents, euroText } from '@/shell/euroCents';
import { ListSection } from '@/shell/ListSection';
import { PhotoSlots } from '@/shell/PhotoSlots';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { productPhotoUrl, sellerApi } from './api';

/** Una opción mientras se escribe; `id` solo si ya estaba guardada. */
interface Draft {
  key: number;
  id?: string;
  name: string;
  stock: string;
}

let lastKey = 0;
const draft = (option?: OwnProduct['variants'][number]): Draft => ({
  key: ++lastKey,
  id: option?.id,
  name: option?.name ?? '',
  stock: option ? String(option.stock) : '',
});

/** Tallas, colores o modelos con sus unidades. Con una sola opción solo se piden las unidades. */
function Options({
  options,
  onChange,
}: {
  options: Draft[];
  onChange: (options: Draft[]) => void;
}) {
  const { t } = useTranslation();
  const many = options.length > 1;
  const set = (key: number, change: Partial<Draft>) =>
    onChange(options.map((option) => (option.key === key ? { ...option, ...change } : option)));
  return (
    <ListSection title={t(many ? 'tienda.options' : 'tienda.sell.units')}>
      <View style={{ gap: space[3] }}>
        {options.map((option, i) => (
          <View
            key={option.key}
            style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[2] }}
          >
            {many ? (
              <View style={{ flex: 2 }}>
                <TextField
                  label={t('tienda.sell.optionName', { n: i + 1 })}
                  value={option.name}
                  onChangeText={(name) => set(option.key, { name })}
                  maxLength={30}
                />
              </View>
            ) : null}
            <View style={{ flex: 1 }}>
              <TextField
                label={many ? t('tienda.sell.unitsOf', { n: i + 1 }) : t('tienda.sell.inStock')}
                value={option.stock}
                onChangeText={(stock) => set(option.key, { stock })}
                keyboardType="number-pad"
                maxLength={4}
              />
            </View>
            {many ? (
              <IconButton
                icon="papelera"
                label={t('tienda.sell.removeOption', { n: i + 1 })}
                onPress={() => onChange(options.filter((other) => other !== option))}
              />
            ) : null}
          </View>
        ))}
        {options.length < PRODUCT_VARIANTS_MAX ? (
          <Button
            label={t('tienda.sell.addOption')}
            icon="anadir"
            variant="ghost"
            onPress={() => onChange([...options, draft()])}
          />
        ) : null}
        <Text variant="bodySm" tone="inkMuted">
          {t('tienda.sell.optionsHelp')}
        </Text>
      </View>
    </ListSection>
  );
}

/** Quitarlo de la venta sin borrarlo; se guarda al tocarlo. */
function OnSale({ product }: { product: OwnProduct }) {
  const { t } = useTranslation();
  const [active, setActive] = useState(product.active);
  const toggle = useAction(async (next: boolean) => {
    await sellerApi.setActive(product.id, next);
    setActive(next);
  });
  return (
    <View>
      <Switch
        label={t('tienda.sell.onSale')}
        description={t('tienda.sell.onSaleText')}
        value={active}
        disabled={toggle.busy}
        onChange={(next) => void toggle.run(next)}
        last
      />
      {toggle.error ? <Text tone="danger">{toggle.error}</Text> : null}
    </View>
  );
}

function Form({ product }: { product?: OwnProduct }) {
  const { t } = useTranslation();
  const [photoIds, setPhotoIds] = useState(product?.photoIds ?? []);
  const [name, setName] = useState(product?.name ?? '');
  const [description, setDescription] = useState(product?.description ?? '');
  const [category, setCategory] = useState<ShopCategory | null>(product?.category ?? null);
  const [price, setPrice] = useState(product ? euroText(product.priceCents) : '');
  const [options, setOptions] = useState<Draft[]>(() =>
    product ? product.variants.map(draft) : [draft()],
  );
  const input = ProductInputSchema.safeParse({
    name,
    description,
    category,
    priceCents: euroCents(price),
    photoIds,
    variants: options.map((option) => ({
      id: option.id,
      name: options.length > 1 ? option.name : '',
      // Vacío no es cero: quien vende tiene que decir cuántas tiene.
      stock: option.stock.trim() ? Number(option.stock) : NaN,
    })),
  });
  const save = useAction(async () => {
    if (product) await sellerApi.updateProduct(product.id, input.data!);
    else await sellerApi.addProduct(input.data!);
    router.back();
  });
  return (
    <EditScreen
      title={t(product ? 'tienda.sell.editProduct' : 'tienda.sell.add')}
      save={save}
      canSave={input.success}
      saveLabel={product ? undefined : t('tienda.sell.publish')}
    >
      {product ? <OnSale product={product} /> : null}
      <PhotoSlots
        photos={photoIds}
        max={PRODUCT_PHOTOS_MAX}
        url={productPhotoUrl}
        upload={sellerApi.uploadPhoto}
        onChange={setPhotoIds}
      />
      <TextField
        label={t('tienda.sell.name')}
        value={name}
        onChangeText={setName}
        maxLength={PRODUCT_NAME_MAX}
      />
      <TextField
        label={t('tienda.sell.price')}
        help={t('tienda.sell.priceHelp')}
        value={price}
        onChangeText={setPrice}
        keyboardType="decimal-pad"
        maxLength={8}
      />
      <Choice
        title={t('tienda.sell.category')}
        options={SHOP_CATEGORIES}
        value={category}
        label={(item) => t(`tienda.category.${item}`)}
        onChange={setCategory}
      />
      <Options options={options} onChange={setOptions} />
      <TextField
        label={t('tienda.sell.description')}
        help={t('common.optional')}
        value={description}
        onChangeText={setDescription}
        maxLength={PRODUCT_TEXT_MAX}
        multiline
      />
    </EditScreen>
  );
}

/** Poner un producto a la venta o cambiarlo (TIE-08). */
export default function ProductForm() {
  const { t } = useTranslation();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { data, failed, reload } = useResource(sellerApi.panel);
  const product = data?.products.find((item) => item.id === id);
  if (id === 'nuevo') return <Form />;
  if (product) return <Form product={product} />;
  return (
    <Screen
      onRefresh={reload}
      failed={failed}
      loading={!failed}
      missing={!!data}
      header={<ScreenHeader title={t('tienda.sell.editProduct')} leading={<BackButton />} />}
    >
      {null}
    </Screen>
  );
}
