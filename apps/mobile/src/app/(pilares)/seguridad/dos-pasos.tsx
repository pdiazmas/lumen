import { SecondFactorPasswordSchema } from '@lumen/contracts';
import { Button, Text, TextField } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { accountApi } from '@/api/identity';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';

/** Activar la verificación en dos pasos (m-nuc-dospasos, NUC-04). */
export default function DosPasos() {
  const { t } = useTranslation();
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [hint, setHint] = useState('');
  const valid = SecondFactorPasswordSchema.safeParse(password).success;
  const mismatch = repeat.length > 0 && repeat !== password;
  const { run, busy, error } = useAction(async () => {
    await accountApi.enableSecondFactor({ password, hint: hint.trim() || undefined });
    router.back();
  });

  return (
    <Screen
      header={<ScreenHeader title={t('auth.secondFactorTitle')} leading={<BackButton />} />}
      footer={
        <Button
          label={t('auth.activate')}
          block
          disabled={!valid || repeat !== password}
          loading={busy}
          onPress={() => void run()}
        />
      }
    >
      <Text tone="inkMuted">{t('auth.secondFactorIntro')}</Text>
      <TextField
        label={t('auth.password')}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
        help={t('auth.passwordHelp')}
        error={error ?? undefined}
      />
      <TextField
        label={t('auth.passwordRepeat')}
        value={repeat}
        onChangeText={setRepeat}
        secureTextEntry
        autoComplete="new-password"
        error={mismatch ? t('auth.passwordMismatch') : undefined}
      />
      <TextField
        label={t('auth.hint')}
        value={hint}
        onChangeText={setHint}
        placeholder={t('auth.hintPlaceholder')}
        maxLength={60}
      />
    </Screen>
  );
}
