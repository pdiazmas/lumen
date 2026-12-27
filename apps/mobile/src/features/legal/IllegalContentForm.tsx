import {
  IllegalContentNoticeSchema,
  LocaleSchema,
  NOTICE_URL_MAX,
  STATEMENT_MAX,
  type IllegalContentNotice,
} from '@lumen/contracts';
import { Button, Checkbox, SecurityAlert, StatusText, Text, TextField } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { request } from '@/api/client';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useCheckedForm } from '@/shell/useCheckedForm';

const orNull = (s: string) => s.trim() || null;

/** Un enlace copiado de la barra del navegador suele venir sin `https://`. */
const withScheme = (s: string) => (!s || /^[a-z]+:\/\//i.test(s) ? s : `https://${s}`);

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
  const { errorOf, refOf, submit } = useCheckedForm(IllegalContentNoticeSchema, {
    url: withScheme(url.trim()),
    explanation: explanation.trim(),
    childAbuse,
    name: orNull(name),
    email: orNull(email),
    goodFaith,
    language: LocaleSchema.safeParse(i18n.language).data,
  });
  const send = useAction(async (notice: IllegalContentNotice) => {
    await request('/v1/illegal-content', { method: 'POST', body: notice });
    setSent(true);
  });
  const goodFaithError = errorOf('goodFaith', t('legal.notice.missing.goodFaith'));

  return (
    <Screen
      header={<ScreenHeader title={t('legal.notice.title')} leading={<BackButton />} />}
      footer={
        sent ? undefined : (
          <Button
            label={t('legal.notice.send')}
            block
            loading={send.busy}
            onPress={submit((notice) => void send.run(notice))}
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
            ref={refOf('url')}
            label={t('legal.notice.url')}
            value={url}
            onChangeText={setUrl}
            error={errorOf('url', t('legal.notice.missing.url'))}
            maxLength={NOTICE_URL_MAX}
            autoCapitalize="none"
            keyboardType="url"
          />
          <TextField
            ref={refOf('explanation')}
            label={t('legal.notice.explanation')}
            help={t('legal.notice.explanationHelp')}
            value={explanation}
            onChangeText={setExplanation}
            error={errorOf('explanation', t('legal.notice.missing.explanation'))}
            maxLength={STATEMENT_MAX}
            multiline
          />
          <Checkbox
            label={t('legal.notice.childAbuse')}
            value={childAbuse}
            onChange={setChildAbuse}
          />
          <TextField
            ref={refOf('name')}
            label={t('legal.notice.name')}
            value={name}
            onChangeText={setName}
            error={errorOf('name', t('legal.notice.missing.name'))}
            maxLength={100}
            autoComplete="name"
          />
          <TextField
            ref={refOf('email')}
            label={t('legal.notice.email')}
            help={t('legal.notice.contactHelp')}
            value={email}
            onChangeText={setEmail}
            error={errorOf('email', t('legal.notice.missing.email'))}
            maxLength={200}
            autoCapitalize="none"
            keyboardType="email-address"
            autoComplete="email"
          />
          <Checkbox label={t('legal.notice.goodFaith')} value={goodFaith} onChange={setGoodFaith} />
          <StatusText message={goodFaithError} />
          <StatusText message={send.error} />
        </>
      )}
    </Screen>
  );
}
