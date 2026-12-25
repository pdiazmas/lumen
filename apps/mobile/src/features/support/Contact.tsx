import { LocaleSchema, SupportContactSchema, type SupportContact } from '@lumen/contracts';
import { Button, SecurityAlert, StatusText, Text, TextField } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { useSendOnce } from '@/api/useSendOnce';
import { AuthScreen } from '@/shell/AuthScreen';
import { useCheckedForm } from '@/shell/useCheckedForm';
import { useAccessFlow } from '@/state/accessFlow';
import { supportApi } from './api';
import { CaseFields, useCaseText } from './CaseFields';

/** Escribir a soporte sin poder entrar en la cuenta: la respuesta llega por correo (USO-05). */
export default function Contact() {
  const { t, i18n } = useTranslation();
  const typed = useAccessFlow((s) => s.contact);
  const [email, setEmail] = useState(typed?.channel === 'email' ? typed.destination : '');
  const { fields, written } = useCaseText();
  const [sent, setSent] = useState<string | null>(null);
  const { errorOf, refOf, submit } = useCheckedForm(SupportContactSchema, {
    email: email.trim(),
    ...written,
    language: LocaleSchema.safeParse(i18n.language).data,
  });
  const contact = useSendOnce(supportApi.contact);
  const send = useAction(async (body: SupportContact) => setSent((await contact(body)).ref), {
    CONFLICT: 'support.contactFull',
  });

  if (sent)
    return (
      <AuthScreen title={t('support.contact')}>
        <SecurityAlert
          tone="success"
          title={t('support.contactSentTitle', { ref: sent })}
          text={t('support.contactSent', { email: email.trim() })}
        />
      </AuthScreen>
    );
  return (
    <AuthScreen
      title={t('support.contact')}
      footer={
        <Button
          label={t('support.send')}
          block
          loading={send.busy}
          onPress={submit((body) => void send.run(body))}
        />
      }
    >
      <Text tone="inkMuted">{t('support.contactIntro')}</Text>
      <TextField
        ref={refOf('email')}
        label={t('support.contactEmail')}
        help={t('support.contactEmailHelp')}
        value={email}
        onChangeText={setEmail}
        error={errorOf('email', t('auth.emailInvalid'))}
        maxLength={200}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        autoComplete="email"
      />
      <CaseFields
        {...fields}
        errorOf={errorOf}
        refOf={refOf}
        textHelp={t('support.contactTextHelp')}
      />
      <Text variant="bodySm" tone="inkMuted">
        {t('support.contactPrivacy')}
      </Text>
      <Button
        label={t('legal.doc.privacidad.title')}
        variant="ghost"
        small
        onPress={() => router.push({ pathname: '/legal/[doc]', params: { doc: 'privacidad' } })}
      />
      <StatusText message={send.error} />
    </AuthScreen>
  );
}
