import { ShopInputSchema, type SellerPanel } from '@lumen/contracts';
import { SecurityAlert, TextField } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { Choice } from '@/shell/Choice';
import { EditScreen } from '@/shell/EditScreen';
import { euroCents, euroText } from '@/shell/euroCents';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { VerifyFirst } from '@/shell/VerifyFirst';
import { useSession } from '@/state/session';
import { sellerApi } from './api';

const DISPATCH_DAYS = [1, 2, 3, 4, 5] as const;

function Form({ shop }: { shop: SellerPanel['shop'] }) {
  const { t } = useTranslation();
  const [name, setName] = useState(shop?.name ?? '');
  const [description, setDescription] = useState(shop?.description ?? '');
  const [shipping, setShipping] = useState(euroText(shop?.shippingCents ?? 0));
  const [dispatchDays, setDispatchDays] = useState(shop?.dispatchDays ?? 2);
  const input = ShopInputSchema.safeParse({
    name,
    description,
    shippingCents: euroCents(shipping),
    dispatchDays,
  });
  const save = useAction(async () => {
    await sellerApi.saveShop(input.data!);
    router.back();
  });
  return (
    <EditScreen
      title={t(shop ? 'tienda.sell.edit' : 'tienda.sell.open')}
      save={save}
      canSave={input.success}
    >
      {save.errorCode === 'FORBIDDEN' ? (
        <SecurityAlert tone="danger" title={t('kyc.title')} text={t('tienda.sell.needVerified')} />
      ) : null}
      <TextField
        label={t('tienda.sell.shopName')}
        value={name}
        onChangeText={setName}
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
    </EditScreen>
  );
}

/** Abrir la tienda propia o cambiar sus datos (TIE-07). Hace falta la identidad verificada. */
export default function ShopForm() {
  const { t } = useTranslation();
  const { data, failed, reload } = useResource(sellerApi.panel);
  const verified = useSession((s) => s.account?.verified);
  const refused = !!data && !data.shop && !verified;
  if (data && !refused) return <Form shop={data.shop} />;
  return (
    <Screen
      onRefresh={reload}
      failed={failed}
      loading={!data && !failed}
      header={<ScreenHeader title={t('tienda.sell.open')} leading={<BackButton />} />}
    >
      {refused ? <VerifyFirst text={t('tienda.sell.needVerified')} back="/tienda/vender" /> : null}
    </Screen>
  );
}
