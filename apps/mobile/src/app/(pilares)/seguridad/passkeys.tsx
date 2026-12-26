import type { Passkey } from '@lumen/contracts';
import { Button, EmptyState, IconButton, ListItem, StatusText, Text } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { accountApi } from '@/api/identity';
import { passkeysSupported } from '@/api/passkeys';
import { refreshAccount } from '@/api/refreshAccount';
import { unlessGone } from '@/api/unlessGone';
import { useResource } from '@/api/useResource';
import { addPasskeyHere } from '@/features/access/addPasskey';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useConfirmedAction } from '@/shell/useConfirmedAction';
import { useFormatDate } from '@/shell/useFormatDate';

/** Passkeys de la cuenta (m-nuc-passkeys): varias por cuenta, se eliminan si se pierde un dispositivo. */
export default function Passkeys() {
  const { t } = useTranslation();
  const { data, failed, reload } = useResource(accountApi.passkeys);
  const add = useConfirmedAction(async () => {
    await addPasskeyHere();
    await Promise.all([reload(), refreshAccount()]);
  });
  const remove = useConfirmedAction(async (id: string) => {
    await unlessGone(accountApi.removePasskey(id));
    await Promise.all([reload(), refreshAccount()]);
  });
  /** La que se ha pedido eliminar, hasta confirmarlo. */
  const [removing, setRemoving] = useState<Passkey | null>(null);
  /** Solo se enseña el fallo de lo último que se ha hecho. */
  const [last, setLast] = useState<'add' | 'remove'>('add');
  const date = useFormatDate();

  return (
    <Screen
      failed={failed && !data}
      loading={!data && !failed}
      onRefresh={reload}
      header={<ScreenHeader title={t('security.passkeys')} leading={<BackButton />} />}
      footer={
        passkeysSupported() ? (
          <Button
            label={t(data?.length ? 'security.addPasskey' : 'auth.passkeyButton')}
            variant="primary"
            icon="anadir"
            block
            loading={add.busy}
            onPress={() => {
              setLast('add');
              void add.run();
            }}
          />
        ) : undefined
      }
    >
      {data?.length === 0 ? <EmptyState icon="huella" title={t('security.noPasskeys')} /> : null}
      {data?.length ? (
        <View>
          <Text variant="label" tone="inkMuted">
            {t('security.inAccount')}
          </Text>
          {data.map((p, i, all) => (
            <ListItem
              key={p.id}
              icon="huella"
              title={p.name}
              subtitle={t('security.createdOn', { date: date(p.createdAt) })}
              last={i === all.length - 1}
              trailing={
                <IconButton
                  icon="cerrar"
                  label={t('security.removePasskey', { name: p.name })}
                  onPress={() => setRemoving(p)}
                />
              }
            />
          ))}
        </View>
      ) : null}
      <Text variant="bodySm" tone="inkMuted">
        {passkeysSupported() ? t('security.lostDevice') : t('auth.passkeyUnavailable')}
      </Text>
      <StatusText variant="bodySm" message={(last === 'add' ? add : remove).error} />
      {removing ? (
        <ConfirmSheet
          title={t('security.removePasskey', { name: removing.name })}
          text={t(
            data?.length === 1 ? 'security.removeLastPasskeyText' : 'security.removePasskeyText',
          )}
          onConfirm={async () => {
            setRemoving(null);
            setLast('remove');
            await remove.run(removing.id);
          }}
          onClose={() => setRemoving(null)}
        />
      ) : null}
      {add.sheet}
      {remove.sheet}
    </Screen>
  );
}
