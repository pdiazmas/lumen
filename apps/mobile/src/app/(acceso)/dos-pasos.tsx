import { Button, Text, TextField } from '@lumen/ui';
import { Redirect } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { completeSignIn } from '@/api/completeSignIn';
import { authApi } from '@/api/identity';
import { useAction } from '@/api/useAction';
import { AuthScreen } from '@/shell/AuthScreen';
import { useAccessFlow } from '@/state/accessFlow';

/** Contraseña de dos pasos al entrar con código desde un dispositivo nuevo (NUC-04). */
export default function DosPasosEntrar() {
  const { t } = useTranslation();
  const pending = useAccessFlow((s) => s.pending);
  const [password, setPassword] = useState('');
  const { run, busy, error } = useAction(async () =>
    completeSignIn(await authApi.secondFactor(pending!.id, password)),
  );

  if (!pending) return <Redirect href="/" />;
  return (
    <AuthScreen
      title={t('auth.secondFactorTitle')}
      footer={
        <Button
          label={t('common.continue')}
          block
          disabled={!password}
          loading={busy}
          onPress={() => void run()}
        />
      }
    >
      <Text tone="inkMuted">{t('auth.secondFactorLoginIntro')}</Text>
      <TextField
        label={t('auth.password')}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
        help={pending.hint ? t('auth.hintIs', { hint: pending.hint }) : undefined}
        error={error ?? undefined}
      />
    </AuthScreen>
  );
}
