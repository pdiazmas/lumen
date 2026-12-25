import { SetUsernameRequestSchema } from '@lumen/contracts';
import { Button, StatusText, Text, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { accountApi } from '@/api/identity';
import { refreshAccount } from '@/api/refreshAccount';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useSession } from '@/state/session';
import { UsernameField, useAvailability } from './UsernameField';

/** Cambiar el @usuario desde Ajustes. El nombre visible no se toca (USO-17). */
export default function ChangeUsername() {
  const { t } = useTranslation();
  const account = useSession((s) => s.account);
  const current = account?.username ?? '';
  const [typed, setTyped] = useState(current);
  const username = typed.trim().replace(/^@/, '').toLowerCase();
  const availability = useAvailability(username);
  const request = SetUsernameRequestSchema.safeParse({
    username,
    displayName: account?.displayName ?? current,
  });
  const ready = request.success && username !== current && availability !== 'taken';
  const save = useAction(async () => {
    if (!request.success) return;
    await accountApi.setUsername(request.data);
    await refreshAccount();
    router.back();
  });

  return (
    <Screen
      header={<ScreenHeader title={t('settings.username')} leading={<BackButton />} />}
      footer={
        <View style={{ gap: space[2] }}>
          <StatusText message={save.error} />
          <Button
            label={t('common.save')}
            block
            loading={save.busy}
            onPress={ready ? () => void save.run() : undefined}
          />
        </View>
      }
    >
      <UsernameField
        value={typed}
        onChangeText={setTyped}
        availability={username === current ? 'unknown' : availability}
      />
      <Text tone="inkMuted">{t('settings.usernameChangeText')}</Text>
    </Screen>
  );
}
