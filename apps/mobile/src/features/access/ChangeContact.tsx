import {
  ContactChannelSchema,
  type ContactChannel,
  type Locale,
  type OtpStartResponse,
} from '@lumen/contracts';
import { Button, OtpField, Text } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { accountApi } from '@/api/identity';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useCheckedForm } from '@/shell/useCheckedForm';
import { useConfirmedAction } from '@/shell/useConfirmedAction';
import { ContactEntrySchema, parseContact } from './contact';
import { ContactField } from './ContactField';
import { ResendCode } from './ResendCode';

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
  const contact = parseContact(channel, typed);
  const { failed, refOf, submit } = useCheckedForm(ContactEntrySchema, { contact });

  // Se enseña el error de lo último que se ha hecho: pedido otro código, el fallo anterior sobra.
  const [last, setLast] = useState<'send' | 'verify'>('send');
  const send = useConfirmedAction(async () => {
    setLast('send');
    if (!contact) return;
    setSent(await accountApi.startContact({ contact, language }));
    setCode('');
  });
  const verify = useConfirmedAction(
    async () => {
      setLast('verify');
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
            loading={send.busy}
            onPress={submit(() => void send.run())}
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
            error={(last === 'verify' ? verify : send).error}
          />
          <ResendCode sent={sent} busy={send.busy} onPress={() => void send.run()} />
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
            onSubmit={submit(() => void send.run())}
            ref={refOf('contact')}
            missing={failed('contact')}
            error={send.error}
          />
        </>
      )}
      {send.sheet}
      {verify.sheet}
    </Screen>
  );
}
