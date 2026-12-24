import { Button, IconButton, ListItem, Text } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { accountApi } from '@/api/identity';
import { passkeysSupported } from '@/api/passkeys';
import { useAction } from '@/api/useAction';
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
  const add = useAction(async () => {
    await addPasskeyHere();
    await reload();
  });
  const remove = useConfirmedAction(async (id: string) => {
    await accountApi.removePasskey(id);
    await reload();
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
            label={t('security.addPasskey')}
            variant="primary"
            icon="anadir"
            block
            loading={add.busy}
            onPress={() => void add.run()}
          />
        ) : undefined
      }
    >
      <View>
        <Text variant="label" tone="inkMuted">
          {t('security.inAccount')}
        </Text>
        {(data ?? []).map((p, i, all) => (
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
      <Text variant="bodySm" tone="inkMuted">
        {passkeysSupported() ? t('security.lostDevice') : t('auth.passkeyUnavailable')}
      </Text>
      {(add.error ?? remove.error) ? (
        <Text variant="bodySm" tone="danger">
          {add.error ?? remove.error}
        </Text>
      ) : null}
      {remove.sheet}
    </Screen>
  );
}
