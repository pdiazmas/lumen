import { CURRENT_TERMS_VERSION, type Destination, type OtpStartRequest } from '@lumen/contracts';
import type { Language } from '@lumen/i18n';
import { Button, Checkbox, ModeSwitcher, StatusText, Text } from '@lumen/ui';
import { router, useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { authApi } from '@/api/identity';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { AuthScreen } from '@/shell/AuthScreen';
import { useCheckedForm } from '@/shell/useCheckedForm';
import { useIsSlow } from '@/shell/useIsSlow';
import { useAccessFlow } from '@/state/accessFlow';
import { usePendingInvite } from '@/features/plus/pendingInvite';
import { ContactEntrySchema, parseContact } from './contact';
import { ContactField } from './ContactField';
import { RememberBrowser } from './RememberBrowser';

type Channel = Destination['channel'];

const FormSchema = ContactEntrySchema.extend({ terms: z.literal(true), adult: z.literal(true) });

/** Formulario de contacto: crear cuenta (m-nuc-registro, d-nuc-registro) o entrar con código. */
export function ContactForm({ signUp }: { signUp: boolean }) {
  const { t, i18n } = useTranslation();
  const navigation = useNavigation();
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
  // Al entrar no hay casillas que marcar.
  const { failed, refOf, submit } = useCheckedForm(FormSchema, {
    contact,
    terms: !signUp || terms,
    adult: !signUp || adult,
  });

  const invitedBy = usePendingInvite((s) => s.code);
  const { run, busy, error } = useAction(async () => {
    if (!contact) return;
    const request: OtpStartRequest = {
      contact,
      language: i18n.language as Language,
      ...(signUp ? { termsVersion: CURRENT_TERMS_VERSION, adultConfirmed: true } : {}),
    };
    useAccessFlow.setState({ asking: request });
    const res = await authApi.startCode(request);
    // Ya ha pedido otro, quizá con el correo corregido: este llega tarde (ESP9-06).
    if (useAccessFlow.getState().asking !== request) return;
    const proceed = () => {
      useAccessFlow.getState().setChallenge(request, res.challengeId, res.resendAfterSeconds);
      router.push('/codigo');
    };
    if (navigation.isFocused()) proceed();
    else onReturn.current = proceed;
  });
  // Si el código sale mientras lee los Términos, se pide al volver; si se ha ido atrás, nunca.
  const onReturn = useRef<(() => void) | null>(null);
  useFocusEffect(
    useCallback(() => {
      const proceed = onReturn.current;
      onReturn.current = null;
      proceed?.();
    }, []),
  );

  const slow = useIsSlow(busy);
  return (
    <AuthScreen
      title={t(signUp ? 'auth.createTitle' : 'auth.signInTitle')}
      footer={
        <Button
          label={t('common.continue')}
          block
          loading={busy}
          onPress={submit(() => void run())}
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
        onSubmit={submit(() => void run())}
        ref={refOf('contact')}
        missing={failed('contact')}
        error={error}
      />
      <StatusText
        variant="bodySm"
        tone="inkMuted"
        message={slow ? t('auth.serverStarting') : null}
      />
      <RememberBrowser />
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
          <StatusText
            variant="bodySm"
            message={failed('terms') || failed('adult') ? t('auth.checkBoxes') : null}
          />
        </>
      ) : null}
    </AuthScreen>
  );
}
