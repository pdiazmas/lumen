import type { Session } from '@lumen/contracts';
import { Button, ListItem, Text } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { accountApi } from '@/api/identity';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';

const ICONS: Record<Session['platform'], 'perfil' | 'inicio'> = {
  ios: 'perfil',
  android: 'perfil',
  web: 'inicio',
  desktop: 'inicio',
};

/** Sesiones abiertas (m-nuc-sesiones, d-nuc-sesiones, NUC-13). */
export default function Sesiones() {
  const { t, i18n } = useTranslation();
  const { data, reload } = useResource(accountApi.sessions);
  const close = useAction(async (id: string) => {
    await accountApi.closeSession(id);
    await reload();
  });
  const closeOthers = useAction(async () => {
    await accountApi.closeOtherSessions();
    await reload();
  });
  const when = (iso: string) =>
    new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(
      new Date(iso),
    );
  const others = (data ?? []).filter((s) => !s.current).length;

  return (
    <Screen
      header={<ScreenHeader title={t('security.sessions')} leading={<BackButton />} />}
      footer={
        others > 0 ? (
          <Button
            label={t('security.closeOthers')}
            variant="danger"
            block
            loading={closeOthers.busy}
            onPress={() => void closeOthers.run()}
          />
        ) : undefined
      }
    >
      <View>
        <Text variant="label" tone="inkMuted">
          {t('security.activeSessions')}
        </Text>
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
                  variant="secondary"
                  small
                  onPress={() => void close.run(s.id)}
                />
              )
            }
          />
        ))}
      </View>
      {(close.error ?? closeOthers.error) ? (
        <Text variant="bodySm" tone="danger">
          {close.error ?? closeOthers.error}
        </Text>
      ) : null}
    </Screen>
  );
}
