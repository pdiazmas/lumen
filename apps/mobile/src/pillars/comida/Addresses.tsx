import {
  ADDRESS_LABEL_MAX,
  ADDRESSES_MAX,
  ADDRESS_MAX,
  AddressInputSchema,
  ORDER_NOTE_MAX,
  type Address,
} from '@lumen/contracts';
import {
  Button,
  EmptyState,
  IconButton,
  ListItem,
  Sheet,
  StatusText,
  Switch,
  Text,
  TextField,
} from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFieldErrors } from '@/shell/useFieldErrors';
import { comidaApi } from './api';

function NewAddress({ onSaved, onClose }: { onSaved: () => void; onClose: () => void }) {
  const { t } = useTranslation();
  const [label, setLabel] = useState('');
  const [line, setLine] = useState('');
  const [instructions, setInstructions] = useState('');
  const [contactless, setContactless] = useState(false);
  const body = AddressInputSchema.safeParse({ label, line, instructions, contactless });
  const check = useFieldErrors(body.error?.issues);
  const save = useAction(async () => {
    if (!body.success) return;
    await comidaApi.saveAddress(body.data);
    onSaved();
  });
  return (
    <Sheet visible title={t('comida.newAddress')} onClose={onClose} busy={save.busy}>
      <TextField
        label={t('comida.addressLabel')}
        help={t('comida.addressLabelHelp')}
        value={label}
        onChangeText={setLabel}
        maxLength={ADDRESS_LABEL_MAX}
        {...check('label', t('comida.addressLabelError'))}
      />
      <TextField
        label={t('comida.address')}
        value={line}
        onChangeText={setLine}
        maxLength={ADDRESS_MAX}
        autoComplete="street-address"
        {...check('line', t('comida.owner.addressError'))}
      />
      <TextField
        label={t('comida.instructions')}
        help={t('comida.instructionsHelp')}
        value={instructions}
        onChangeText={setInstructions}
        maxLength={ORDER_NOTE_MAX}
      />
      <Switch
        label={t('comida.contactless')}
        description={t('comida.contactlessText')}
        value={contactless}
        onChange={setContactless}
        last
      />
      <StatusText message={save.error} />
      <Button
        label={t('common.save')}
        block
        loading={save.busy}
        onPress={body.success ? () => void save.run() : undefined}
      />
    </Sheet>
  );
}

/** Direcciones de entrega guardadas con sus instrucciones (m-com-direcciones; COM-33). */
export default function Addresses() {
  const { t } = useTranslation();
  const { data, failed, reload } = useFocusedResource(comidaApi.addresses);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<Address | null>(null);
  const remove = async (address: Address) => {
    await comidaApi.deleteAddress(address.id);
    setRemoving(null);
    await reload();
  };
  const addresses = data?.addresses ?? [];
  return (
    <Screen
      onRefresh={reload}
      failed={failed && !data}
      loading={!data && !failed}
      header={<ScreenHeader title={t('comida.addresses')} leading={<BackButton />} />}
      footer={
        <Button
          label={t('comida.newAddress')}
          icon="anadir"
          block
          onPress={addresses.length < ADDRESSES_MAX ? () => setAdding(true) : undefined}
        />
      }
    >
      {addresses.length < ADDRESSES_MAX ? null : (
        <Text tone="inkMuted">{t('comida.addressesFull', { count: ADDRESSES_MAX })}</Text>
      )}
      {data && !addresses.length ? (
        <EmptyState
          icon="ubicacion"
          title={t('comida.noAddresses')}
          text={t('comida.noAddressesText')}
        />
      ) : null}
      <View>
        {addresses.map((address, i) => (
          <ListItem
            key={address.id}
            icon="ubicacion"
            title={address.label}
            subtitle={
              address.instructions ? `${address.line} · ${address.instructions}` : address.line
            }
            trailing={
              <IconButton
                icon="papelera"
                label={t('comida.deleteAddress', { name: address.label })}
                onPress={() => setRemoving(address)}
              />
            }
            last={i === addresses.length - 1}
          />
        ))}
      </View>
      {removing ? (
        <ConfirmSheet
          title={t('comida.deleteAddress', { name: removing.label })}
          text={t('comida.deleteAddressText')}
          onConfirm={() => remove(removing)}
          onClose={() => setRemoving(null)}
        />
      ) : null}
      {adding ? (
        <NewAddress
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            void reload();
          }}
        />
      ) : null}
    </Screen>
  );
}
