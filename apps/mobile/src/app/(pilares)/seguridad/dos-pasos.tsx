import { EnableSecondFactorRequestSchema } from '@lumen/contracts';
import { Button, SecurityAlert, StatusText, Text, TextField } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { accountApi } from '@/api/identity';
import { refreshAccount } from '@/api/refreshAccount';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useCheckedForm } from '@/shell/useCheckedForm';
import { useConfirmedAction } from '@/shell/useConfirmedAction';
import { useSession } from '@/state/session';

/** Activar, cambiar o quitar la verificación en dos pasos (m-nuc-dospasos, NUC-04). */
export default function DosPasos() {
  const { t } = useTranslation();
  const account = useSession((s) => s.account);
  // Se ha podido poner o quitar en otro dispositivo.
  useFocusedResource(refreshAccount);
  const active = !!account?.secondFactor;
  const [removing, setRemoving] = useState(false);
  const [password, setPassword] = useState('');
  const [repeat, setRepeat] = useState('');
  const [hint, setHint] = useState('');
  const { errorOf, refOf, submit } = useCheckedForm(EnableSecondFactorRequestSchema, {
    password,
    hint: hint.trim() || undefined,
  });
  const [tried, setTried] = useState(false);
  const mismatch = (tried || repeat.length > 0) && repeat !== password;
  // Con la contraseña dentro, el servidor rechaza la pista: la vería quien intenta entrar.
  const revealing = password !== '' && hint.toLowerCase().includes(password.toLowerCase());
  const save = useConfirmedAction(
    async () => {
      await accountApi.enableSecondFactor({ password, hint: hint.trim() || undefined });
      await refreshAccount();
      router.back();
      // Los demás datos ya los comprueba el formulario: lo que rechaza el servidor es una muy usada.
    },
    { VALIDATION_FAILED: t('auth.passwordCommon') },
  );
  const remove = useConfirmedAction(async () => {
    await accountApi.disableSecondFactor();
    await refreshAccount();
    router.back();
  });

  return (
    <Screen
      header={<ScreenHeader title={t('auth.secondFactorTitle')} leading={<BackButton />} />}
      footer={
        <Button
          label={t(active ? 'auth.changePassword' : 'auth.activate')}
          block
          loading={save.busy}
          onPress={() => {
            setTried(true);
            submit(() => (repeat === password ? void save.run() : undefined))();
          }}
        />
      }
    >
      {active ? (
        <SecurityAlert
          tone="success"
          icon="verificado"
          title={t('auth.secondFactorActive')}
          text={t('auth.secondFactorActiveText')}
          actions={
            <Button
              label={t('auth.secondFactorRemove')}
              variant="secondary"
              small
              loading={remove.busy}
              onPress={() => setRemoving(true)}
            />
          }
        />
      ) : (
        <Text tone="inkMuted">{t('auth.secondFactorIntro')}</Text>
      )}
      <StatusText variant="bodySm" message={remove.error} />
      {account?.verified ? null : (
        <Text variant="bodySm" tone="inkMuted">
          {t('auth.secondFactorUnverified')}
        </Text>
      )}
      <TextField
        ref={refOf('password')}
        label={t(active ? 'auth.newPassword' : 'auth.password')}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="new-password"
        help={t('auth.passwordHelp')}
        error={errorOf('password', t('auth.passwordHelp')) ?? save.error ?? undefined}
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
        ref={refOf('hint')}
        label={t('auth.hint')}
        value={hint}
        onChangeText={setHint}
        help={t('auth.hintHelp')}
        maxLength={60}
        error={revealing ? t('auth.hintReveals') : undefined}
      />
      {removing ? (
        <ConfirmSheet
          title={t('auth.secondFactorRemove')}
          text={t('auth.secondFactorRemoveText')}
          onConfirm={async () => {
            setRemoving(false);
            await remove.run();
          }}
          onClose={() => setRemoving(false)}
        />
      ) : null}
      {save.sheet}
      {remove.sheet}
    </Screen>
  );
}
