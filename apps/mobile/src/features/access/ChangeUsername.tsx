import { SetUsernameRequestSchema, type SetUsernameRequest } from '@lumen/contracts';
import { Button, Text, announce } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { accountApi } from '@/api/identity';
import { refreshAccount } from '@/api/refreshAccount';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useCheckedForm } from '@/shell/useCheckedForm';
import { useConfirmedAction } from '@/shell/useConfirmedAction';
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
  const { errorOf, refOf, submit } = useCheckedForm(SetUsernameRequestSchema, { username });
  const save = useConfirmedAction(async (body: SetUsernameRequest) => {
    await accountApi.setUsername(body);
    await refreshAccount();
    announce(t('settings.usernameChanged', { username: body.username }));
    router.back();
  });

  return (
    <Screen
      header={<ScreenHeader title={t('settings.username')} leading={<BackButton />} />}
      footer={
        <Button
          label={t('common.save')}
          block
          loading={save.busy}
          // Ocupado ya se ve en su campo.
          onPress={
            availability === 'taken'
              ? undefined
              : submit((body) => (username === current ? router.back() : void save.run(body)))
          }
        />
      }
    >
      <UsernameField
        ref={refOf('username')}
        value={typed}
        onChangeText={setTyped}
        availability={username === current ? 'unknown' : availability}
        error={errorOf('username', t('auth.usernameRules')) ?? save.error ?? undefined}
      />
      <Text tone="inkMuted">{t('settings.usernameChangeText')}</Text>
      {save.sheet}
    </Screen>
  );
}
