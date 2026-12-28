import {
  PRICE_LEVELS,
  PREP_MINUTES_MIN,
  PREP_MINUTES_MAX,
  VENUE_NAME_MAX,
  VENUE_ABOUT_MAX,
  ADDRESS_MAX,
  CUISINES,
  OwnedRestaurantInputSchema,
  SEATS_MAX,
  type Cuisine,
  type OwnedRestaurantInput,
  type PriceLevel,
  type Venue,
} from '@lumen/contracts';
import { StatusText, Switch, TextField, space } from '@lumen/ui';
import type { Href } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { Choice } from '@/shell/Choice';
import { EditScreen } from '@/shell/EditScreen';
import { euroCents, euroText } from '@/shell/euroCents';
import { SectionTitle } from '@/shell/ListSection';
import { endTime, maskTime } from '@/shell/masks';
import { useBusinessFields } from '@/shell/useBusinessFields';
import { useFieldErrors } from '@/shell/useFieldErrors';
import { useUnsaved } from '@/shell/useUnsaved';

const digits = (text: string) => text.replace(/\D/g, '');

/** Lo que trae el formulario de alta antes de escribir nada. */
const NEW_VENUE: Venue = {
  name: '',
  address: '',
  description: '',
  cuisine: CUISINES[0],
  priceLevel: 2,
  prepMinutes: 20,
  opensAt: '12:00',
  closesAt: '23:00',
  seats: 0,
  delivery: false,
  pickup: true,
  deliveryFeeCents: 0,
};

/**
 * La ficha de un restaurante propio (COM-28): el mismo formulario para darlo de alta y para
 * corregirlo. El horario va en 24 horas y abrir y cerrar a la misma hora significa no cerrar.
 */
export function VenueForm({
  title,
  venue = NEW_VENUE,
  onSave,
  notice,
  children,
}: {
  title: string;
  venue?: Venue;
  /** Guarda la ficha; si devuelve una pantalla, se va a ella en vez de volver. */
  onSave: (body: OwnedRestaurantInput) => Promise<Href | void>;
  /** Aviso sobre los campos, según por qué no se ha podido guardar. */
  notice?: (refused: ReturnType<typeof useAction>['errorCode']) => ReactNode;
  /** Lo que va tras los campos. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(venue.name);
  const [address, setAddress] = useState(venue.address);
  const [description, setDescription] = useState(venue.description);
  const [cuisine, setCuisine] = useState<Cuisine>(venue.cuisine);
  const [priceLevel, setPriceLevel] = useState<PriceLevel>(venue.priceLevel);
  const [prep, setPrep] = useState(String(venue.prepMinutes));
  const [opensAt, setOpensAt] = useState(venue.opensAt);
  const [closesAt, setClosesAt] = useState(venue.closesAt);
  const [seats, setSeats] = useState(String(venue.seats));
  const [delivery, setDelivery] = useState(venue.delivery);
  const [pickup, setPickup] = useState(venue.pickup);
  const [fee, setFee] = useState(euroText(venue.deliveryFeeCents));
  const business = useBusinessFields(venue.business, true);
  const input = {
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
    business: business.input,
  };
  const body = OwnedRestaurantInputSchema.safeParse(input);
  const written = JSON.stringify(input);
  const [initial] = useState(written);
  const { exit, sheet } = useUnsaved(written !== initial);
  const save = useAction(async () => {
    if (body.success) exit((await onSave(body.data)) ?? undefined);
  });
  const check = useFieldErrors(body.error?.issues);
  const opening = check('opensAt', t('comida.owner.hourError'));
  const closing = check('closesAt', t('comida.owner.hourError'));
  return (
    <EditScreen title={title} save={save} canSave={body.success} changed={written !== initial}>
      {sheet}
      {notice?.(save.errorCode)}
      <TextField
        label={t('comida.owner.name')}
        value={name}
        onChangeText={setName}
        maxLength={VENUE_NAME_MAX}
        {...check('name', t('comida.owner.nameError'))}
      />
      <TextField
        label={t('comida.owner.address')}
        value={address}
        onChangeText={setAddress}
        maxLength={ADDRESS_MAX}
        {...check('address', t('comida.owner.addressError'))}
      />
      <TextField
        label={t('comida.owner.about')}
        value={description}
        onChangeText={setDescription}
        maxLength={VENUE_ABOUT_MAX}
        multiline
      />
      <SectionTitle>{t('comida.owner.serving')}</SectionTitle>
      <View>
        <Switch label={t('comida.mode.recoger')} value={pickup} onChange={setPickup} />
        <Switch label={t('comida.mode.domicilio')} value={delivery} onChange={setDelivery} last />
      </View>
      <StatusText message={pickup || delivery ? null : t('comida.owner.servingError')} />
      {delivery ? (
        <TextField
          label={t('comida.owner.deliveryFee')}
          help={t('comida.owner.deliveryFeeHelp')}
          value={fee}
          onChangeText={setFee}
          keyboardType="decimal-pad"
          maxLength={5}
          {...check('deliveryFeeCents', t('comida.owner.deliveryFeeError'))}
        />
      ) : null}
      <Choice
        wrap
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
        spoken={(level) => t(`comida.priceLevel.${level}`)}
        onChange={setPriceLevel}
      />
      <View style={{ flexDirection: 'row', gap: space[3] }}>
        <View style={{ flex: 1 }}>
          <TextField
            label={t('comida.owner.opensAt')}
            help={t('comida.owner.hoursHelp')}
            value={opensAt}
            onChangeText={(text) => setOpensAt(maskTime(text))}
            keyboardType="number-pad"
            maxLength={5}
            {...opening}
            onBlur={() => {
              setOpensAt(endTime(opensAt));
              opening.onBlur();
            }}
          />
        </View>
        <View style={{ flex: 1 }}>
          <TextField
            label={t('comida.owner.closesAt')}
            value={closesAt}
            onChangeText={(text) => setClosesAt(maskTime(text))}
            keyboardType="number-pad"
            maxLength={5}
            {...closing}
            onBlur={() => {
              setClosesAt(endTime(closesAt));
              closing.onBlur();
            }}
          />
        </View>
      </View>
      <TextField
        label={t('comida.owner.prepMinutes')}
        value={prep}
        onChangeText={(text) => setPrep(digits(text))}
        keyboardType="number-pad"
        maxLength={2}
        {...check(
          'prepMinutes',
          t('comida.owner.prepError', { min: PREP_MINUTES_MIN, max: PREP_MINUTES_MAX }),
        )}
      />
      <TextField
        label={t('comida.owner.seats')}
        help={t('comida.owner.seatsHelp')}
        value={seats}
        onChangeText={(text) => setSeats(digits(text))}
        keyboardType="number-pad"
        maxLength={3}
        {...check('seats', t('comida.owner.seatsError', { max: SEATS_MAX }))}
      />
      {business.fields}
      {children}
    </EditScreen>
  );
}
