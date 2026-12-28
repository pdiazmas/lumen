import {
  PRODUCT_NAME_MAX,
  PRODUCT_PHOTOS_MAX,
  PRODUCT_PRICE_MAX_CENTS,
  PRODUCT_PRICE_MIN_CENTS,
  PRODUCT_TEXT_MAX,
  PRODUCT_VARIANTS_MAX,
  ProductInputSchema,
  SHOP_CATEGORIES,
  SHOP_COMMISSION_PERCENT,
  type OwnProduct,
  type ShopCategory,
} from '@lumen/contracts';
import { Button, IconButton, StatusText, Switch, Text, TextField, space } from '@lumen/ui';
import { randomUUID } from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { useEuros } from '@/purchases/useEuros';
import { BackButton } from '@/shell/BackButton';
import { Choice } from '@/shell/Choice';
import { EditScreen } from '@/shell/EditScreen';
import { euroCents, euroText } from '@/shell/euroCents';
import { ListSection } from '@/shell/ListSection';
import { PhotoSlots } from '@/shell/PhotoSlots';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useLeaveGuard } from '@/shell/useLeaveGuard';
import { productPhotoUrl, sellerApi } from './api';

/** Una opción mientras se escribe; `id` solo si ya estaba guardada. */
interface Draft {
  key: number;
  id?: string;
  name: string;
  /** Se le ha puesto nombre: se sigue viendo aunque quede sola. */
  named: boolean;
  stock: string;
  /** Las que había al abrir el formulario. */
  seenStock?: number;
}

/** Lo que se queda LUMEN de un precio, redondeado como en el servidor. */
const commissionOf = (cents: number) => Math.round((cents * SHOP_COMMISSION_PERCENT) / 100);

const PRODUCT_NAME_MIN = 2;
/** Vacío no es cero: quien vende tiene que decir cuántas tiene. */
const UNITS = /^\d+$/;
/** Lo que ya se ha vendido no se puede convertir en otra cosa. */
const CHANGE_ERRORS = { CONFLICT: 'tienda.sell.sameProduct' };
const ADD_ERRORS = { CONFLICT: 'tienda.sell.tooMany' };

let lastKey = 0;
const draft = (option?: OwnProduct['variants'][number]): Draft => ({
  key: ++lastKey,
  id: option?.id,
  name: option?.name ?? '',
  named: !!option?.name,
  stock: option ? String(option.stock) : '',
  seenStock: option?.stock,
});

/** Tallas, colores o modelos con sus unidades. De una sola sin nombre solo se piden las unidades. */
function Options({
  options,
  repeated,
  onChange,
}: {
  options: Draft[];
  /** Hay dos opciones con el mismo nombre. */
  repeated: boolean;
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
            {many || option.named ? (
              <View style={{ flex: 2 }}>
                <TextField
                  label={t('tienda.sell.optionName', { n: i + 1 })}
                  value={option.name}
                  onChangeText={(name) => set(option.key, { name, named: true })}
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
        <StatusText message={repeated ? t('tienda.sell.repeatedOption') : null} />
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
      <StatusText message={toggle.error} />
    </View>
  );
}

function Form({ product }: { product?: OwnProduct }) {
  const { t } = useTranslation();
  const euros = useEuros();
  // Fijo desde que se abre: repetir un envío cortado no crea el producto dos veces.
  const [id] = useState(() => product?.id ?? randomUUID());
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
      name: option.name,
      stock: UNITS.test(option.stock.trim()) ? Number(option.stock) : NaN,
      seenStock: option.seenStock,
    })),
  });
  // Se compara con lo que había al abrir la pantalla.
  const now = JSON.stringify([photoIds, name, description, category, price, options]);
  const [before] = useState(now);
  const { sheet, leave } = useLeaveGuard(now !== before);
  const [uploading, setUploading] = useState(false);
  // Repetir lo mismo tras un corte lleva la misma clave: no suma existencias otra vez.
  const attempt = useRef({ sent: '', saveKey: '' });
  const save = useAction(
    async () => {
      if (attempt.current.sent !== now) attempt.current = { sent: now, saveKey: randomUUID() };
      await sellerApi.saveProduct(id, { ...input.data!, saveKey: attempt.current.saveKey });
      // Uno nuevo se confirma en Vender, también si se llegó por un enlace y no hay a dónde volver.
      leave(
        product
          ? undefined
          : () => router.dismissTo({ pathname: '/tienda/vender', params: { publicado: id } }),
      );
    },
    product ? CHANGE_ERRORS : ADD_ERRORS,
  );
  const names = options.map((option) => option.name.trim().toLowerCase()).filter(Boolean);
  const repeated = options.length > 1 && new Set(names).size < names.length;
  const priceCents = euroCents(price);
  const priced =
    priceCents !== null &&
    priceCents >= PRODUCT_PRICE_MIN_CENTS &&
    priceCents <= PRODUCT_PRICE_MAX_CENTS;
  const lacking = uploading
    ? 'uploading'
    : !photoIds.length
      ? 'photo'
      : name.trim().length < PRODUCT_NAME_MIN
        ? 'name'
        : !priced
          ? 'price'
          : !category
            ? 'category'
            : options.some((option) => !UNITS.test(option.stock.trim()))
              ? 'units'
              : options.length > 1 && names.length < options.length
                ? 'optionName'
                : null;
  const priceError = t('tienda.sell.priceError', {
    min: euros(PRODUCT_PRICE_MIN_CENTS),
    max: euros(PRODUCT_PRICE_MAX_CENTS),
  });
  return (
    <EditScreen
      title={t(product ? 'tienda.sell.editProduct' : 'tienda.sell.add')}
      save={save}
      canSave={input.success && !uploading}
      hint={lacking ? t(`tienda.sell.missing.${lacking}`) : undefined}
      changed={!product || now !== before}
      saveLabel={product ? undefined : t('tienda.sell.publish')}
    >
      {product ? <OnSale product={product} /> : null}
      <PhotoSlots
        photos={photoIds}
        max={PRODUCT_PHOTOS_MAX}
        url={productPhotoUrl}
        upload={sellerApi.uploadPhoto}
        onChange={setPhotoIds}
        onBusy={setUploading}
      />
      <TextField
        label={t('tienda.sell.name')}
        value={name}
        onChangeText={setName}
        maxLength={PRODUCT_NAME_MAX}
      />
      <TextField
        label={t('tienda.sell.price')}
        help={
          priced
            ? t('tienda.sell.youGet', {
                amount: euros(priceCents - commissionOf(priceCents)),
                percent: SHOP_COMMISSION_PERCENT,
              })
            : t('tienda.sell.priceHelp')
        }
        error={price.trim() && !priced ? priceError : undefined}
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
        // La elegida, siempre a la vista.
        wrap
        onChange={setCategory}
      />
      <Options options={options} repeated={repeated} onChange={setOptions} />
      <TextField
        label={t('tienda.sell.description')}
        help={t('common.optional')}
        value={description}
        onChangeText={setDescription}
        maxLength={PRODUCT_TEXT_MAX}
        multiline
      />
      {sheet}
    </EditScreen>
  );
}

/** Poner un producto a la venta o cambiarlo (TIE-08). */
export default function ProductForm() {
  const { id } = useLocalSearchParams<{ id: string }>();
  if (id === 'nuevo') return <Form />;
  return <EditProduct key={id} id={id} />;
}

function EditProduct({ id }: { id: string }) {
  const { t } = useTranslation();
  const { data, failed, missing, reload } = useResource(
    useCallback(() => sellerApi.product(id), [id]),
  );
  if (data) return <Form product={data} />;
  return (
    <Screen
      onRefresh={reload}
      failed={failed}
      loading={!failed}
      missing={missing}
      header={<ScreenHeader title={t('tienda.sell.editProduct')} leading={<BackButton />} />}
    >
      {null}
    </Screen>
  );
}
