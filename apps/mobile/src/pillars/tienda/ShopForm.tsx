import {
  SHIPPING_ADDRESS_MAX,
  SHOP_SHIPPING_MAX_CENTS,
  ShopInputSchema,
  isReservedShopName,
  type SellerPanel,
} from '@lumen/contracts';
import { TextField } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { Choice } from '@/shell/Choice';
import { EditScreen } from '@/shell/EditScreen';
import { euroCents, euroText } from '@/shell/euroCents';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useLeaveGuard } from '@/shell/useLeaveGuard';
import { VerifyFirst } from '@/shell/VerifyFirst';
import { useSession } from '@/state/session';
import { useEuros } from '@/purchases/useEuros';
import { sellerApi } from './api';

const DISPATCH_DAYS = [1, 2, 3, 4, 5] as const;

const SHOP_NAME_MIN = 2;
const RETURN_ADDRESS_MIN = 10;

function Form({ panel: { shop, returnAddress: savedAddress } }: { panel: SellerPanel }) {
  const { t } = useTranslation();
  const euros = useEuros();
  const [name, setName] = useState(shop?.name ?? '');
  const [description, setDescription] = useState(shop?.description ?? '');
  const [returnAddress, setReturnAddress] = useState(savedAddress);
  const [shipping, setShipping] = useState(euroText(shop?.shippingCents ?? 0));
  const [dispatchDays, setDispatchDays] = useState(shop?.dispatchDays ?? 2);
  const shippingCents = euroCents(shipping);
  const input = ShopInputSchema.safeParse({
    name,
    description,
    returnAddress,
    shippingCents,
    dispatchDays,
  });
  // La ley deja 14 días para devolver: sin una dirección, quien compra no sabría a dónde.
  const addressed = returnAddress.trim().length >= RETURN_ADDRESS_MIN;
  const lacking =
    name.trim().length < SHOP_NAME_MIN ? 'shopName' : addressed ? null : 'returnAddress';
  const changed =
    name !== (shop?.name ?? '') ||
    description !== (shop?.description ?? '') ||
    returnAddress !== savedAddress ||
    shippingCents !== (shop?.shippingCents ?? 0) ||
    dispatchDays !== (shop?.dispatchDays ?? 2);
  const { sheet, leave } = useLeaveGuard(changed);
  const save = useAction(async () => {
    await sellerApi.saveShop(input.data!);
    leave();
  });
  const dearShipping = shippingCents === null || shippingCents > SHOP_SHIPPING_MAX_CENTS;
  return (
    <EditScreen
      title={t(shop ? 'tienda.sell.edit' : 'tienda.sell.open')}
      save={save}
      canSave={input.success && addressed}
      changed={changed}
      hint={lacking ? t(`tienda.sell.missing.${lacking}`) : undefined}
    >
      <TextField
        label={t('tienda.sell.shopName')}
        value={name}
        onChangeText={setName}
        error={isReservedShopName(name) ? t('tienda.sell.reservedName') : undefined}
        maxLength={40}
      />
      <TextField
        label={t('tienda.sell.about')}
        help={t('common.optional')}
        value={description}
        onChangeText={setDescription}
        maxLength={300}
        multiline
      />
      <TextField
        label={t('tienda.sell.shippingPrice')}
        help={t('tienda.sell.shippingHelp')}
        error={
          dearShipping
            ? t('tienda.sell.shippingError', { amount: euros(SHOP_SHIPPING_MAX_CENTS) })
            : undefined
        }
        value={shipping}
        onChangeText={setShipping}
        keyboardType="decimal-pad"
        maxLength={5}
      />
      <Choice
        title={t('tienda.sell.dispatchDays')}
        options={DISPATCH_DAYS}
        value={dispatchDays as (typeof DISPATCH_DAYS)[number]}
        label={(count) => t('tienda.sell.days', { count })}
        onChange={setDispatchDays}
      />
      <TextField
        label={t('tienda.sell.returnAddress')}
        help={t('tienda.sell.returnAddressHelp')}
        error={
          returnAddress.trim() && !addressed ? t('tienda.sell.missing.returnAddress') : undefined
        }
        value={returnAddress}
        onChangeText={setReturnAddress}
        maxLength={SHIPPING_ADDRESS_MAX}
        textContentType="fullStreetAddress"
        multiline
      />
      {sheet}
    </EditScreen>
  );
}

/** Abrir la tienda propia o cambiar sus datos (TIE-07). Hace falta la identidad verificada. */
export default function ShopForm() {
  const { t } = useTranslation();
  const { data, failed, reload } = useResource(sellerApi.panel);
  const verified = useSession((s) => s.account?.verified);
  const refused = !!data && !data.shop && !verified;
  if (data && !refused) return <Form panel={data} />;
  return (
    <Screen
      onRefresh={reload}
      failed={failed}
      loading={!data && !failed}
      header={<ScreenHeader title={t('tienda.sell.open')} leading={<BackButton />} />}
    >
      {refused ? (
        <VerifyFirst text={t('tienda.sell.needs.identidadText')} back="/tienda/vender" />
      ) : null}
    </Screen>
  );
}
