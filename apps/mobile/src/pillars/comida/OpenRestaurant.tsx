import {
  ADDRESS_MAX,
  CUISINES,
  OwnedRestaurantInputSchema,
  type Cuisine,
  type PriceLevel,
} from '@lumen/contracts';
import { SecurityAlert, Switch, TextField } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { Choice } from '@/shell/Choice';
import { BackButton } from '@/shell/BackButton';
import { EditScreen } from '@/shell/EditScreen';
import { euroCents } from '@/shell/euroCents';
import { SectionTitle } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { VerifyFirst } from '@/shell/VerifyFirst';
import { useSession } from '@/state/session';
import { comidaApi } from './api';
import { HourFields } from './HourFields';

const PRICE_LEVELS: readonly PriceLevel[] = [1, 2, 3];

/** El horario va en 24 horas; abrir y cerrar a la misma hora significa no cerrar. */
function Form() {
  const { t } = useTranslation();
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [description, setDescription] = useState('');
  const [cuisine, setCuisine] = useState<Cuisine>(CUISINES[0]);
  const [priceLevel, setPriceLevel] = useState<PriceLevel>(2);
  const [prep, setPrep] = useState('20');
  const [opensAt, setOpensAt] = useState('12:00');
  const [closesAt, setClosesAt] = useState('23:00');
  const [seats, setSeats] = useState('0');
  const [delivery, setDelivery] = useState(false);
  const [pickup, setPickup] = useState(true);
  const [fee, setFee] = useState('0');
  const body = OwnedRestaurantInputSchema.safeParse({
    name,
    address,
    description,
    cuisine,
    priceLevel,
    prepMinutes: Number(prep),
    opensAt,
    closesAt,
    seats: Number(seats),
    delivery,
    pickup,
    deliveryFeeCents: delivery ? euroCents(fee) : 0,
  });
  const save = useAction(async () => {
    if (!body.success) return;
    const { id } = await comidaApi.openRestaurant(body.data);
    router.replace({ pathname: '/comida/panel/[id]', params: { id } });
  });
  return (
    <EditScreen title={t('comida.owner.open')} save={save} canSave={body.success}>
      {save.errorCode === 'FORBIDDEN' || save.errorCode === 'CONFLICT' ? (
        <SecurityAlert
          tone="danger"
          title={t('comida.owner.cannotOpen')}
          text={t(
            save.errorCode === 'FORBIDDEN' ? 'comida.owner.needVerified' : 'comida.owner.limit',
          )}
        />
      ) : null}
      <TextField
        label={t('comida.owner.name')}
        value={name}
        onChangeText={setName}
        maxLength={60}
      />
      <TextField
        label={t('comida.owner.address')}
        value={address}
        onChangeText={setAddress}
        maxLength={ADDRESS_MAX}
      />
      <TextField
        label={t('comida.owner.about')}
        value={description}
        onChangeText={setDescription}
        maxLength={200}
        multiline
      />
      <SectionTitle>{t('comida.owner.serving')}</SectionTitle>
      <View>
        <Switch label={t('comida.mode.recoger')} value={pickup} onChange={setPickup} />
        <Switch label={t('comida.mode.domicilio')} value={delivery} onChange={setDelivery} last />
      </View>
      {delivery ? (
        <TextField
          label={t('comida.owner.deliveryFee')}
          value={fee}
          onChangeText={setFee}
          keyboardType="decimal-pad"
          maxLength={5}
        />
      ) : null}
      <Choice
        title={t('comida.owner.cuisine')}
        options={CUISINES}
        value={cuisine}
        label={(item) => t(`comida.cuisine.${item}`)}
        onChange={setCuisine}
      />
      <Choice
        title={t('comida.owner.priceLevel')}
        options={PRICE_LEVELS}
        value={priceLevel}
        label={(level) => '€'.repeat(level)}
        onChange={setPriceLevel}
      />
      <HourFields
        opensAt={opensAt}
        closesAt={closesAt}
        onOpensAt={setOpensAt}
        onClosesAt={setClosesAt}
      />
      <TextField
        label={t('comida.owner.prepMinutes')}
        value={prep}
        onChangeText={setPrep}
        keyboardType="number-pad"
        maxLength={2}
      />
      <TextField
        label={t('comida.owner.seats')}
        help={t('comida.owner.seatsHelp')}
        value={seats}
        onChangeText={setSeats}
        keyboardType="number-pad"
        maxLength={3}
      />
    </EditScreen>
  );
}

/** Dar de alta un restaurante propio (COM-28). Hace falta la identidad verificada: se dice antes. */
export default function OpenRestaurant() {
  const { t } = useTranslation();
  const verified = useSession((s) => s.account?.verified);
  if (verified) return <Form />;
  return (
    <Screen header={<ScreenHeader title={t('comida.owner.open')} leading={<BackButton />} />}>
      <VerifyFirst text={t('comida.owner.needVerified')} back="/comida/mis-restaurantes" />
    </Screen>
  );
}
