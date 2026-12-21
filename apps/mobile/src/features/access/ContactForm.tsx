import { CURRENT_TERMS_VERSION, DestinationSchema, type Destination } from '@lumen/contracts';
import { Button, Checkbox, ModeSwitcher, Text, TextField } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { authApi } from '@/api/identity';
import { useAction } from '@/api/useAction';
import { AuthScreen } from '@/shell/AuthScreen';
import { useAccessFlow } from '@/state/accessFlow';

type Channel = Destination['channel'];

/** Formulario de contacto: crear cuenta (m-nuc-registro, d-nuc-registro) o entrar con código. */
export function ContactForm({ signUp }: { signUp: boolean }) {
  const { t } = useTranslation();
  // Si se viene de intentar entrar sin cuenta, el contacto ya escrito se conserva.
  const previous = useAccessFlow((s) => s.contact);
  const [channel, setChannel] = useState<Channel>(previous?.channel ?? 'phone');
  const [destination, setDestination] = useState(previous?.destination ?? '');
  const [terms, setTerms] = useState(false);
  const [adult, setAdult] = useState(false);
  const contact = DestinationSchema.safeParse({
    channel,
    destination: destination.replace(/\s/g, ''),
  });
  const ready = contact.success && (!signUp || (terms && adult));

  const { run, busy, error } = useAction(async () => {
    if (!contact.success) return;
    const res = await authApi.startCode({
      contact: contact.data,
      ...(signUp ? { termsVersion: CURRENT_TERMS_VERSION, adultConfirmed: true } : {}),
    });
    useAccessFlow.getState().setChallenge(contact.data, res.challengeId, res.resendAfterSeconds);
    router.push('/codigo');
  });

  return (
    <AuthScreen
      title={t(signUp ? 'auth.createTitle' : 'auth.signInTitle')}
      footer={
        <Button
          label={t('common.continue')}
          block
          disabled={!ready}
          loading={busy}
          onPress={() => void run()}
        />
      }
    >
      <ModeSwitcher
        active={channel}
        onChange={(key) => setChannel(key as Channel)}
        modes={[
          { key: 'phone', label: t('auth.phone') },
          { key: 'email', label: t('auth.email') },
        ]}
      />
      <TextField
        label={t(channel === 'phone' ? 'auth.phoneLabel' : 'auth.emailLabel')}
        help={t('auth.codeHelp')}
        error={error ?? undefined}
        value={destination}
        onChangeText={setDestination}
        keyboardType={channel === 'phone' ? 'phone-pad' : 'email-address'}
        autoComplete={channel === 'phone' ? 'tel' : 'email'}
        autoCapitalize="none"
        placeholder={channel === 'phone' ? '+34 612 345 678' : 'marta@ejemplo.com'}
      />
      {signUp ? (
        <>
          <Checkbox label={t('auth.acceptTerms')} value={terms} onChange={setTerms} />
          <Button
            label={t('auth.readTerms')}
            variant="ghost"
            small
            onPress={() => router.push('/legal')}
          />
          <Checkbox label={t('auth.confirmAdult')} value={adult} onChange={setAdult} />
        </>
      ) : (
        <Text variant="bodySm" tone="inkMuted">
          {t('auth.codeHelp')}
        </Text>
      )}
    </AuthScreen>
  );
}
