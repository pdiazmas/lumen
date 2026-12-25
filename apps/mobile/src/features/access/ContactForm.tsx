import { CURRENT_TERMS_VERSION, type Destination, type OtpStartRequest } from '@lumen/contracts';
import type { Language } from '@lumen/i18n';
import { Button, Checkbox, ModeSwitcher, Text } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { authApi } from '@/api/identity';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { AuthScreen } from '@/shell/AuthScreen';
import { useAccessFlow } from '@/state/accessFlow';
import { usePendingInvite } from '@/features/plus/pendingInvite';
import { parseContact } from './contact';
import { ContactField } from './ContactField';

type Channel = Destination['channel'];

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
  const [terms, setTerms] = useState(false);
  const [adult, setAdult] = useState(false);
  const contact = parseContact(channel, typed[channel]);
  const ready = contact !== null && (!signUp || (terms && adult));

  const invitedBy = usePendingInvite((s) => s.code);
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
      {signUp && invitedBy ? <Text>{t('invite.invitedBy', { user: invitedBy })}</Text> : null}
      {channels.length > 1 ? (
        <ModeSwitcher
          active={channel}
          onChange={(key) => setChosen(key as Channel)}
          modes={channels.map((key) => ({ key, label: t(`auth.${key}`) }))}
        />
      ) : null}
      <ContactField
        key={channel}
        channel={channel}
        value={typed[channel]}
        onChange={(text) => setTyped((all) => ({ ...all, [channel]: text }))}
        onSubmit={() => {
          if (ready) void run();
        }}
        error={error}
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
