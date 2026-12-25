import {
  ContactChannelSchema,
  type ContactChannel,
  type Locale,
  type OtpStartResponse,
} from '@lumen/contracts';
import { Button, OtpField, StatusText, Text } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { accountApi } from '@/api/identity';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useConfirmedAction } from '@/shell/useConfirmedAction';
import { parseContact } from './contact';
import { ContactField } from './ContactField';
import { mmss, useCountdown } from './useCountdown';

const CODE_LENGTH = 6;

/** Poner un correo o un teléfono nuevo: se escribe, llega un código y al acertarlo queda guardado. */
export default function ChangeContact() {
  const { t, i18n } = useTranslation();
  const { canal } = useLocalSearchParams<{ canal: string }>();
  const channel: ContactChannel = ContactChannelSchema.safeParse(canal).data ?? 'email';
  const language = i18n.language as Locale;
  const [typed, setTyped] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState<OtpStartResponse | null>(null);
  const left = useCountdown(sent?.resendAfterSeconds ?? 0, sent?.challengeId ?? null);
  const contact = parseContact(channel, typed);

  const send = useConfirmedAction(async () => {
    if (!contact) return;
    setSent(await accountApi.startContact({ contact, language }));
    setCode('');
  });
  const verify = useAction(
    async () => {
      if (!sent) return;
      await accountApi.verifyContact({ challengeId: sent.challengeId, code, language });
      router.back();
    },
    { CONFLICT: 'contacts.taken' },
  );

  return (
    <Screen
      header={
        <ScreenHeader
          title={t(channel === 'email' ? 'contacts.newEmail' : 'contacts.newPhone')}
          leading={<BackButton />}
        />
      }
      footer={
        sent ? (
          <Button
            label={t('auth.verify')}
            block
            disabled={code.length < CODE_LENGTH}
            loading={verify.busy}
            onPress={() => void verify.run()}
          />
        ) : (
          <Button
            label={t('common.continue')}
            block
            disabled={!contact}
            loading={send.busy}
            onPress={() => void send.run()}
          />
        )
      }
    >
      {sent && contact ? (
        <>
          <Text tone="inkMuted">
            {t(channel === 'email' ? 'auth.codeSentEmail' : 'auth.codeSent', {
              destination: contact.destination,
            })}
          </Text>
          <OtpField
            label={t('auth.codeLabel')}
            length={CODE_LENGTH}
            value={code}
            onChange={setCode}
            autoFocus
          />
          <StatusText variant="bodySm" message={verify.error ?? send.error} />
          {left > 0 ? (
            <Text variant="bodySm" tone="inkMuted">
              {t('auth.resendIn', { time: mmss(left) })}
            </Text>
          ) : (
            <Button
              label={t('auth.resend')}
              variant="ghost"
              small
              loading={send.busy}
              onPress={() => void send.run()}
            />
          )}
          <Button
            label={t(channel === 'email' ? 'auth.changeEmail' : 'auth.changePhone')}
            variant="ghost"
            small
            onPress={() => setSent(null)}
          />
        </>
      ) : (
        <>
          <Text tone="inkMuted">{t('contacts.changeIntro')}</Text>
          <ContactField
            channel={channel}
            value={typed}
            onChange={setTyped}
            onSubmit={() => void send.run()}
            error={send.error}
          />
        </>
      )}
      {send.sheet}
    </Screen>
  );
}
