import type { BlockedAccount } from '@lumen/contracts';
import { Avatar, Button, EmptyState, ListItem, StatusText, Text } from '@lumen/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { safetyApi } from '@/api/safety';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';

/** Bloqueados (m-nuc-bloqueados, NUC-19): un bloqueo vale en todos los pilares. */
export default function Bloqueados() {
  const { t } = useTranslation();
  const date = useFormatDate();
  const load = useCallback(() => safetyApi.blocked(), []);
  const { data, failed, reload } = useResource<BlockedAccount[]>(load);
  const unblock = useAction(async (accountId: string) => {
    await safetyApi.unblock(accountId);
    await reload();
  });

  return (
    <Screen
      failed={failed && !data}
      loading={!data && !failed}
      onRefresh={reload}
      header={<ScreenHeader title={t('safety.blocked')} leading={<BackButton />} />}
    >
      <Text tone="inkMuted">{t('safety.blockedIntro')}</Text>
      <StatusText variant="bodySm" message={unblock.error} />
      {data && data.length === 0 ? (
        <EmptyState icon="candado" title={t('safety.noBlocked')} text={t('safety.noBlockedText')} />
      ) : (
        <View>
          {(data ?? []).map((b, i) => {
            const name = b.displayName ?? b.username ?? '';
            return (
              <ListItem
                key={b.accountId}
                leading={<Avatar name={name} />}
                title={name}
                subtitle={t('safety.blockedOn', { date: date(b.blockedAt) })}
                trailing={
                  <Button
                    label={t('safety.unblock')}
                    variant="secondary"
                    small
                    onPress={() => void unblock.run(b.accountId)}
                  />
                }
                last={i === data!.length - 1}
              />
            );
          })}
        </View>
      )}
    </Screen>
  );
}
