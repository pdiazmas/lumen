import {
  SHIPPING_ADDRESS_MAX,
  SHOP_SHIPPING_MAX_CENTS,
  ShopInputSchema,
  isLatinName,
  isReservedShopName,
  type SellerPanel,
  type Shop,
} from '@lumen/contracts';
import { StatusText, Switch, TextField } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { Choice } from '@/shell/Choice';
import { EditScreen } from '@/shell/EditScreen';
import { euroCents, euroText } from '@/shell/euroCents';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useBusinessFields } from '@/shell/useBusinessFields';
import { useLeaveGuard } from '@/shell/useLeaveGuard';
import { VerifyFirst } from '@/shell/VerifyFirst';
import { useSession } from '@/state/session';
import { useEuros } from '@/purchases/useEuros';
import { sellerApi } from './api';
import { isFullAddress } from './shipping';

const DISPATCH_DAYS = [1, 2, 3, 4, 5] as const;

const SHOP_NAME_MIN = 2;

/** Vacaciones (TIE-07): se aplica al tocarlo, sin guardar lo demás. */
function Holiday({ shop }: { shop: Shop }) {
  const { t } = useTranslation();
  const [paused, setPaused] = useState(shop.paused);
  const toggle = useAction(async (next: boolean) => {
    await sellerApi.pause(next);
    setPaused(next);
  });
  return (
    <View>
      <Switch
        label={t('tienda.sell.onHoliday')}
        description={t('tienda.sell.onHolidayText')}
        value={paused}
        disabled={toggle.busy}
        onChange={(next) => void toggle.run(next)}
        last
      />
      <StatusText message={toggle.error} />
    </View>
  );
}

function Form({ panel }: { panel: SellerPanel }) {
  const { shop, returnAddress: savedAddress } = panel;
  const { t } = useTranslation();
  const euros = useEuros();
  const [name, setName] = useState(shop?.name ?? '');
  const [description, setDescription] = useState(shop?.description ?? '');
  const [returnAddress, setReturnAddress] = useState(savedAddress);
  const [shipping, setShipping] = useState(euroText(shop?.shippingCents ?? 0));
  const [dispatchDays, setDispatchDays] = useState(shop?.dispatchDays ?? 2);
  const business = useBusinessFields(panel.business);
  const written = JSON.stringify(business.input);
  const [savedBusiness] = useState(written);
  const shippingCents = euroCents(shipping);
  const input = ShopInputSchema.safeParse({
    name,
    description,
    returnAddress,
    shippingCents,
    dispatchDays,
    business: business.input,
  });
  // La ley deja 14 días para devolver: sin una dirección, quien compra no sabría a dónde.
  const addressed = isFullAddress(returnAddress);
  const lacking =
    name.trim().length < SHOP_NAME_MIN
      ? 'shopName'
      : !addressed
        ? 'returnAddress'
        : business.filled
          ? null
          : 'business';
  const changed =
    name !== (shop?.name ?? '') ||
    description !== (shop?.description ?? '') ||
    returnAddress !== savedAddress ||
    shippingCents !== (shop?.shippingCents ?? 0) ||
    dispatchDays !== (shop?.dispatchDays ?? 2) ||
    written !== savedBusiness;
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
      {shop ? <Holiday shop={shop} /> : null}
      <TextField
        label={t('tienda.sell.shopName')}
        value={name}
        onChangeText={setName}
        error={
          !isLatinName(name)
            ? t('tienda.sell.latinName')
            : isReservedShopName(name)
              ? t('tienda.sell.reservedName')
              : undefined
        }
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
        value={returnAddress}
        onChangeText={setReturnAddress}
        maxLength={SHIPPING_ADDRESS_MAX}
        textContentType="fullStreetAddress"
        multiline
      />
      {business.fields}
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
      header={
        <ScreenHeader
          title={t(refused ? 'tienda.sell.open' : 'tienda.sell.edit')}
          leading={<BackButton />}
        />
      }
    >
      {refused ? (
        <VerifyFirst text={t('tienda.sell.needs.identidadText')} back="/tienda/vender" />
      ) : null}
    </Screen>
  );
}
