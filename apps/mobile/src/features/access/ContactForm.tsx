import { CURRENT_TERMS_VERSION, type Destination, type OtpStartRequest } from '@lumen/contracts';
import type { Language } from '@lumen/i18n';
import { Button, Checkbox, ModeSwitcher, TextField } from '@lumen/ui';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { authApi } from '@/api/identity';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { AuthScreen } from '@/shell/AuthScreen';
import { useAccessFlow } from '@/state/accessFlow';
import { parseContact } from './contact';

type Channel = Destination['channel'];

/** Sin escribir este tiempo se da lo escrito por acabado. */
const TYPING_PAUSE_MS = 2000;

const FIELDS = {
  phone: {
    label: 'auth.phoneLabel',
    invalid: 'auth.phoneInvalid',
    placeholder: '612 345 678',
    keyboardType: 'phone-pad',
    autoComplete: 'tel',
  },
  email: {
    label: 'auth.emailLabel',
    invalid: 'auth.emailInvalid',
    placeholder: 'marta@ejemplo.com',
    keyboardType: 'email-address',
    autoComplete: 'email',
  },
} as const;

/** Formulario de contacto: crear cuenta (m-nuc-registro, d-nuc-registro) o entrar con código. */
export function ContactForm({ signUp }: { signUp: boolean }) {
  const { t, i18n } = useTranslation();
  // Si se viene de intentar entrar sin cuenta, el contacto ya escrito se conserva.
  const previous = useAccessFlow((s) => s.contact);
  // Mientras no responde el servidor (o si no contesta) se ofrecen los dos canales.
  const { data: methods } = useResource(authApi.methods);
  const channels: Channel[] = methods?.channels.length ? methods.channels : ['phone', 'email'];
  const [chosen, setChosen] = useState<Channel>(previous?.channel ?? 'phone');
  const channel = channels.includes(chosen) ? chosen : channels[0]!;
  const [typed, setTyped] = useState<Record<Channel, string>>({
    phone: '',
    email: '',
    ...(previous ? { [previous.channel]: previous.destination } : {}),
  });
  /** El aviso de formato espera a una pausa o a salir del campo: no corrige a media palabra. */
  const [checked, setChecked] = useState(false);
  const [terms, setTerms] = useState(false);
  const [adult, setAdult] = useState(false);
  const field = FIELDS[channel];
  const contact = parseContact(channel, typed[channel]);
  useEffect(() => {
    const pause = setTimeout(() => setChecked(true), TYPING_PAUSE_MS);
    return () => clearTimeout(pause);
  }, [typed]);
  const ready = contact !== null && (!signUp || (terms && adult));
  const invalid = checked && typed[channel].trim() !== '' && !contact;

  const { run, busy, error } = useAction(async () => {
    if (!contact) return;
    const request: OtpStartRequest = {
      contact,
      language: i18n.language as Language,
      ...(signUp ? { termsVersion: CURRENT_TERMS_VERSION, adultConfirmed: true } : {}),
    };
    const res = await authApi.startCode(request);
    useAccessFlow.getState().setChallenge(request, res.challengeId, res.resendAfterSeconds);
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
      {channels.length > 1 ? (
        <ModeSwitcher
          active={channel}
          onChange={(key) => {
            setChosen(key as Channel);
            setChecked(false);
          }}
          modes={channels.map((key) => ({ key, label: t(`auth.${key}`) }))}
        />
      ) : null}
      <TextField
        key={channel}
        label={t(field.label)}
        help={t('auth.codeHelp')}
        error={invalid ? t(field.invalid) : (error ?? undefined)}
        value={typed[channel]}
        onChangeText={(text) => {
          setChecked(false);
          setTyped((all) => ({ ...all, [channel]: text }));
        }}
        onBlur={() => setChecked(true)}
        keyboardType={field.keyboardType}
        autoComplete={field.autoComplete}
        autoCapitalize="none"
        autoCorrect={false}
        placeholder={field.placeholder}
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
      ) : null}
    </AuthScreen>
  );
}
