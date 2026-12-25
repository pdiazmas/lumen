import { Button, EmptyState, IconButton, ListItem, StatusText, Text } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { accountApi } from '@/api/identity';
import { passkeysSupported } from '@/api/passkeys';
import { refreshAccount } from '@/api/refreshAccount';
import { useResource } from '@/api/useResource';
import { addPasskeyHere } from '@/features/access/addPasskey';
import { BackButton } from '@/shell/BackButton';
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
    await accountApi.removePasskey(id);
    await Promise.all([reload(), refreshAccount()]);
  });
  const date = useFormatDate();

  return (
    <Screen
      failed={failed && !data}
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
            onPress={() => void add.run()}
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
                  onPress={() => void remove.run(p.id)}
                />
              }
            />
          ))}
        </View>
      ) : null}
      <Text variant="bodySm" tone="inkMuted">
        {passkeysSupported() ? t('security.lostDevice') : t('auth.passkeyUnavailable')}
      </Text>
      <StatusText variant="bodySm" message={add.error ?? remove.error} />
      {add.sheet}
      {remove.sheet}
    </Screen>
  );
}
