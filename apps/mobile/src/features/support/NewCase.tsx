import {
  SUPPORT_OPEN_MAX,
  SUPPORT_SUBJECT_MAX,
  SUPPORT_TEXT_MAX,
  SupportOpenSchema,
  type SupportOpen,
  type SupportTopic,
} from '@lumen/contracts';
import { Button, Chip, SecurityAlert, Text, TextField, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useSendOnce } from '@/api/useSendOnce';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useCheckedForm } from '@/shell/useCheckedForm';
import { supportApi } from './api';
import { availableTopics } from './guides';

/** Abrir un caso: tema, asunto y lo que pasa. Lo lee una persona del equipo (TRV-08). */
export default function NewCase() {
  const { t } = useTranslation();
  const { tema } = useLocalSearchParams<{ tema?: string }>();
  const topics = availableTopics();
  const [topic, setTopic] = useState<SupportTopic>(topics.find((x) => x === tema) ?? 'nucleo');
  const [subject, setSubject] = useState('');
  const [text, setText] = useState('');
  const { data: cases } = useFocusedResource(supportApi.mine);
  const full = (cases ?? []).filter((c) => c.status !== 'resuelto').length >= SUPPORT_OPEN_MAX;
  const { errorOf, submit } = useCheckedForm(SupportOpenSchema, {
    topic,
    subject: subject.trim(),
    text: text.trim(),
  });
  const open = useSendOnce(supportApi.open);
  const send = useAction(async (body: SupportOpen) => {
    const created = await open(body);
    router.replace({ pathname: '/ayuda/caso/[id]', params: { id: created.id } });
  });

  return (
    <Screen
      header={<ScreenHeader title={t('support.contact')} leading={<BackButton />} />}
      footer={
        <Button
          label={t('support.newSend')}
          block
          loading={send.busy}
          onPress={full ? undefined : submit((body) => void send.run(body))}
        />
      }
    >
      {full ? (
        <SecurityAlert
          tone="warning"
          title={t('support.tooManyTitle')}
          text={t('support.tooMany')}
        />
      ) : null}
      <ListSection radiogroup title={t('support.newTopic')}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
          {topics.map((x) => (
            <Chip
              key={x}
              label={t(`moderation.origin.${x}`)}
              selected={topic === x}
              onPress={() => setTopic(x)}
            />
          ))}
        </View>
      </ListSection>
      <TextField
        label={t('support.newSubject')}
        value={subject}
        onChangeText={setSubject}
        error={errorOf('subject', t('support.missing.subject'))}
        maxLength={SUPPORT_SUBJECT_MAX}
      />
      <TextField
        label={t('support.newText')}
        value={text}
        onChangeText={setText}
        error={errorOf('text', t('support.missing.text'))}
        maxLength={SUPPORT_TEXT_MAX}
        multiline
      />
      <Text variant="bodySm" tone="inkMuted">
        {t('support.newHint')}
      </Text>
      {send.error ? <Text tone="danger">{send.error}</Text> : null}
    </Screen>
  );
}
