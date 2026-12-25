import { IllegalContentNoticeSchema, LocaleSchema } from '@lumen/contracts';
import { Button, Checkbox, SecurityAlert, Text, TextField } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { request } from '@/api/client';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';

const orNull = (s: string) => s.trim() || null;

/**
 * Aviso de contenido ilegal (art. 16 de la DSA, CUM-02). Público, sin cuenta, también en la web.
 * Nombre y correo solo pueden faltar si se avisa de abuso sexual infantil.
 */
export default function IllegalContentForm() {
  const { t, i18n } = useTranslation();
  const [url, setUrl] = useState('');
  const [explanation, setExplanation] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [childAbuse, setChildAbuse] = useState(false);
  const [goodFaith, setGoodFaith] = useState(false);
  const [sent, setSent] = useState(false);
  const notice = IllegalContentNoticeSchema.safeParse({
    url: url.trim(),
    explanation: explanation.trim(),
    childAbuse,
    name: orNull(name),
    email: orNull(email),
    goodFaith,
    language: LocaleSchema.safeParse(i18n.language).data,
  });
  const send = useAction(async () => {
    if (!notice.success) return;
    await request('/v1/illegal-content', { method: 'POST', body: notice.data });
    setSent(true);
  });

  return (
    <Screen
      header={<ScreenHeader title={t('legal.notice.title')} leading={<BackButton />} />}
      footer={
        sent ? undefined : (
          <Button
            label={t('legal.notice.send')}
            block
            loading={send.busy}
            onPress={notice.success ? () => void send.run() : undefined}
          />
        )
      }
    >
      {sent ? (
        <SecurityAlert
          tone="success"
          title={t('legal.notice.sentTitle')}
          text={t('legal.notice.sent')}
        />
      ) : (
        <>
          <Text tone="inkMuted">{t('legal.notice.intro')}</Text>
          <TextField
            label={t('legal.notice.url')}
            value={url}
            onChangeText={setUrl}
            autoCapitalize="none"
            keyboardType="url"
          />
          <TextField
            label={t('legal.notice.explanation')}
            help={t('legal.notice.explanationHelp')}
            value={explanation}
            onChangeText={setExplanation}
            multiline
          />
          <Checkbox
            label={t('legal.notice.childAbuse')}
            value={childAbuse}
            onChange={setChildAbuse}
          />
          <TextField
            label={t('legal.notice.name')}
            value={name}
            onChangeText={setName}
            autoComplete="name"
          />
          <TextField
            label={t('legal.notice.email')}
            help={t('legal.notice.contactHelp')}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
          />
          <Checkbox label={t('legal.notice.goodFaith')} value={goodFaith} onChange={setGoodFaith} />
          {send.error ? <Text tone="danger">{send.error}</Text> : null}
        </>
      )}
    </Screen>
  );
}
