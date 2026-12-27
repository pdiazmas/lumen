import { SUPPORT_SUBJECT_MAX, SUPPORT_TEXT_MAX } from '@lumen/contracts';
import { Text, TextField, type TextFieldProps } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

/** Asunto y lo que pasa, tal como se escriben y como se mandan. */
export function useCaseText(initialSubject = '') {
  const [subject, setSubject] = useState(initialSubject);
  const [text, setText] = useState('');
  return {
    fields: { subject, setSubject, text, setText },
    written: { subject: subject.trim(), text: text.trim() },
  };
}

/** Los dos campos de un caso nuevo, con o sin haber entrado en la cuenta. */
export function CaseFields({
  subject,
  setSubject,
  text,
  setText,
  textHelp,
  errorOf,
  refOf,
}: ReturnType<typeof useCaseText>['fields'] & {
  textHelp?: string;
  errorOf: (field: 'subject' | 'text', message: string) => string | undefined;
  refOf: (field: 'subject' | 'text') => TextFieldProps['ref'];
}) {
  const { t } = useTranslation();
  return (
    <>
      <TextField
        ref={refOf('subject')}
        label={t('support.newSubject')}
        value={subject}
        onChangeText={setSubject}
        error={errorOf('subject', t('support.missing.subject'))}
        maxLength={SUPPORT_SUBJECT_MAX}
      />
      <TextField
        ref={refOf('text')}
        label={t('support.newText')}
        help={textHelp}
        value={text}
        onChangeText={setText}
        error={errorOf('text', t('support.missing.text'))}
        maxLength={SUPPORT_TEXT_MAX}
        multiline
      />
      <Text variant="bodySm" tone="inkMuted">
        {t('support.newHint')}
      </Text>
    </>
  );
}
