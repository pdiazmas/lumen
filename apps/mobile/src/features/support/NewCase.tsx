import { SUPPORT_OPEN_MAX, SupportOpenSchema, type SupportTopic } from '@lumen/contracts';
import { Button, Chip, SecurityAlert, Text, TextField, space } from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useFocusedResource } from '@/api/useFocusedResource';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { supportApi } from './api';
import { availableTopics } from './guides';

/** Abrir un caso: tema, asunto y lo que pasa. Lo lee una persona del equipo (TRV-08). */
export default function NewCase() {
  const { t } = useTranslation();
  const { tema, asunto = '' } = useLocalSearchParams<{ tema?: string; asunto?: string }>();
  const topics = availableTopics();
  const [topic, setTopic] = useState<SupportTopic>(topics.find((x) => x === tema) ?? 'nucleo');
  const [subject, setSubject] = useState(asunto);
  const [text, setText] = useState('');
  const { data: cases } = useFocusedResource(supportApi.mine);
  const full = (cases ?? []).filter((c) => c.status !== 'resuelto').length >= SUPPORT_OPEN_MAX;
  const body = { topic, subject: subject.trim(), text: text.trim() };
  const valid = SupportOpenSchema.safeParse(body).success;
  const send = useAction(async () => {
    const created = await supportApi.open(body);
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
          onPress={valid && !full ? () => void send.run() : undefined}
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
      <TextField label={t('support.newSubject')} value={subject} onChangeText={setSubject} />
      <TextField label={t('support.newText')} value={text} onChangeText={setText} multiline />
      <Text variant="bodySm" tone="inkMuted">
        {t('support.newHint')}
      </Text>
      {send.error ? <Text tone="danger">{send.error}</Text> : null}
    </Screen>
  );
}
