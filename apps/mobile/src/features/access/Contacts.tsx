import type { AccountContactInfo, ContactChannel } from '@lumen/contracts';
import { Button, ListItem, SecurityAlert, StatusText, Text } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { accountApi, authApi } from '@/api/identity';
import { unlessGone } from '@/api/unlessGone';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useConfirmedAction } from '@/shell/useConfirmedAction';

const CHANNELS = [
  { channel: 'email', icon: 'chat' },
  { channel: 'phone', icon: 'movil' },
] as const;

/** Correo y teléfono con los que se entra: verlos, cambiarlos, añadir el que falta o quitar uno. */
export default function Contacts() {
  const { t } = useTranslation();
  const { recuperada } = useLocalSearchParams<{ recuperada?: string }>();
  const load = useCallback(async () => {
    const [contacts, methods] = await Promise.all([accountApi.contacts(), authApi.methods()]);
    return { contacts, channels: methods.channels };
  }, []);
  const { data, failed, reload } = useFocusedResource(load);
  const [removing, setRemoving] = useState<AccountContactInfo | null>(null);
  const remove = useConfirmedAction(async (channel: ContactChannel) => {
    await unlessGone(accountApi.removeContact(channel));
    await reload();
  });
  const of = (channel: ContactChannel) => data?.contacts.find((c) => c.channel === channel);
  // Un canal por el que este servidor no puede escribir solo sale si la cuenta ya lo tiene.
  const rows = CHANNELS.filter(({ channel }) => of(channel) || data?.channels.includes(channel));

  return (
    <Screen
      failed={failed && !data}
      loading={!data && !failed}
      onRefresh={reload}
      header={<ScreenHeader title={t('contacts.title')} leading={<BackButton />} />}
    >
      {recuperada ? (
        <SecurityAlert
          tone="warning"
          title={t('contacts.recoveredTitle')}
          text={t(
            data?.contacts.length === 0 ? 'contacts.recoveredNone' : 'contacts.recoveredText',
          )}
        />
      ) : null}
      <Text tone="inkMuted">{t('contacts.intro')}</Text>
      {data ? (
        <ListSection title={t('contacts.yours')}>
          {rows.map(({ channel, icon }, i) => (
            <ListItem
              key={channel}
              icon={icon}
              title={t(`auth.${channel}`)}
              subtitle={of(channel)?.destination ?? t('contacts.none')}
              trailing={
                <Text tone="inkMuted">{t(of(channel) ? 'contacts.change' : 'contacts.add')}</Text>
              }
              chevron
              last={i === rows.length - 1}
              onPress={() =>
                router.push({ pathname: '/ajustes/contacto/[canal]', params: { canal: channel } })
              }
            />
          ))}
        </ListSection>
      ) : null}
      {data && data.contacts.length > 1
        ? data.contacts.map((contact) => (
            <Button
              key={contact.channel}
              label={t(
                contact.channel === 'email' ? 'contacts.removeEmail' : 'contacts.removePhone',
              )}
              variant="ghost"
              small
              onPress={() => setRemoving(contact)}
            />
          ))
        : null}
      <StatusText variant="bodySm" message={remove.error} />
      {removing ? (
        <ConfirmSheet
          title={t(removing.channel === 'email' ? 'contacts.removeEmail' : 'contacts.removePhone')}
          text={t('contacts.removeText', { contact: removing.destination })}
          onConfirm={async () => {
            setRemoving(null);
            await remove.run(removing.channel);
          }}
          onClose={() => setRemoving(null)}
        />
      ) : null}
      {remove.sheet}
    </Screen>
  );
}
