import type { Session } from '@lumen/contracts';
import { Button, ListItem, StatusText, Text } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { accountApi } from '@/api/identity';
import { unlessGone } from '@/api/unlessGone';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useFormatDate } from '@/shell/useFormatDate';

const ICONS: Record<Session['platform'], 'movil' | 'ordenador'> = {
  ios: 'movil',
  android: 'movil',
  web: 'ordenador',
  desktop: 'ordenador',
};

/** Sesiones abiertas (m-nuc-sesiones, d-nuc-sesiones, NUC-13). */
export default function Sesiones() {
  const { t } = useTranslation();
  const { data, failed, reload } = useResource(accountApi.sessions);
  const close = useAction(async (id: string) => {
    await unlessGone(accountApi.closeSession(id));
    await reload();
  });
  const closeOthers = useAction(async () => {
    await accountApi.closeOtherSessions();
    await reload();
  });
  /** Solo se enseña el fallo de lo último que se ha hecho. */
  const [last, setLast] = useState<'one' | 'others'>('one');
  const when = useFormatDate({ dateStyle: 'medium', timeStyle: 'short' });
  const others = (data ?? []).filter((s) => !s.current).length;

  return (
    <Screen
      failed={failed && !data}
      loading={!data && !failed}
      onRefresh={reload}
      header={<ScreenHeader title={t('security.sessions')} leading={<BackButton />} />}
      footer={
        others > 0 ? (
          <Button
            label={t('security.closeOthers')}
            variant="danger"
            block
            loading={closeOthers.busy}
            onPress={() => {
              setLast('others');
              void closeOthers.run();
            }}
          />
        ) : undefined
      }
    >
      <View>
        {data ? (
          <Text variant="label" tone="inkMuted">
            {t('security.activeSessions')}
          </Text>
        ) : null}
        {(data ?? []).map((s, i, all) => (
          <ListItem
            key={s.id}
            icon={ICONS[s.platform]}
            title={s.deviceName}
            subtitle={
              s.current ? `${t('security.now')} · ${t('security.thisDevice')}` : when(s.lastSeenAt)
            }
            last={i === all.length - 1}
            trailing={
              s.current ? undefined : (
                <Button
                  label={t('security.close')}
                  accessibilityLabel={t('security.closeOne', { name: s.deviceName })}
                  variant="secondary"
                  small
                  onPress={() => {
                    setLast('one');
                    void close.run(s.id);
                  }}
                />
              )
            }
          />
        ))}
      </View>
      <StatusText variant="bodySm" message={(last === 'one' ? close : closeOthers).error} />
    </Screen>
  );
}
