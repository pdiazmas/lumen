import { Button, Text, TextField } from '@lumen/ui';
import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { askPhone } from '@/api/approvals';
import { completeSignIn } from '@/api/completeSignIn';
import { authApi } from '@/api/identity';
import { useAction } from '@/api/useAction';
import { PhoneApproval } from '@/features/access/PhoneApproval';
import { AuthScreen } from '@/shell/AuthScreen';
import { useAccessFlow } from '@/state/accessFlow';

/** Contraseña de dos pasos al entrar con código desde un dispositivo nuevo (NUC-04). */
export default function DosPasosEntrar() {
  const { t } = useTranslation();
  const pending = useAccessFlow((s) => s.pending);
  const setUsername = useAccessFlow((s) => s.setUsername);
  const [password, setPassword] = useState('');
  // Suelto y con «?»: el compilador de React lee lo que usa la acción al pintar, y al terminar de
  // entrar `pending` ya no está.
  const pendingId = pending?.id;
  const { run, busy, error, errorCode } = useAction(
    async () => {
      if (pendingId) await completeSignIn(await authApi.secondFactor(pendingId, password));
    },
    { INVALID_CREDENTIALS: 'auth.invalidPassword', CHALLENGE_EXPIRED: 'auth.signInExpired' },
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
        onSubmitEditing={() => void run()}
        error={error ?? undefined}
      />
      {/* Aparte del campo: al fallar, que es cuando hace falta, el error no la tapa. */}
      {pending.hint ? (
        <Text variant="bodySm" tone="inkMuted">
          {t('auth.hintIs', { hint: pending.hint })}
        </Text>
      ) : null}
      <PhoneApproval
        ask={() => askPhone.secondFactor(pending.id)}
        onApproved={async ({ result }) => {
          if (result) await completeSignIn(result);
        }}
      />
      {errorCode === 'CHALLENGE_EXPIRED' ? (
        <Button
          label={t('auth.startAgain')}
          variant="secondary"
          onPress={() => router.replace('/entrar')}
        />
      ) : null}
      <Button
        label={t('auth.forgotPassword')}
        variant="ghost"
        small
        onPress={() => {
          // La recuperación se lo pide, y quizá no lo recuerde.
          if (pending.username) setUsername(pending.username);
          router.push('/recuperar');
        }}
      />
    </AuthScreen>
  );
}
