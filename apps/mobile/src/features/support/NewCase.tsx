import {
  SUPPORT_OPEN_MAX,
  SUPPORT_SUBJECT_MAX,
  SupportOpenSchema,
  type SupportOpen,
  type SupportTopic,
} from '@lumen/contracts';
import { Button, Chip, SecurityAlert, StatusText, space } from '@lumen/ui';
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
import { CaseFields, useCaseText } from './CaseFields';
import { availableTopics } from './guides';

/** Abrir un caso: tema, asunto y lo que pasa. Lo lee una persona del equipo (TRV-08). */
export default function NewCase() {
  const { t } = useTranslation();
  const { tema, asunto } = useLocalSearchParams<{ tema?: string; asunto?: string }>();
  const topics = availableTopics();
  const [topic, setTopic] = useState<SupportTopic>(topics.find((x) => x === tema) ?? 'nucleo');
  const { fields, written } = useCaseText(asunto?.slice(0, SUPPORT_SUBJECT_MAX));
  const { data: cases } = useFocusedResource(supportApi.mine);
  const full = (cases ?? []).filter((c) => c.waitingSince).length >= SUPPORT_OPEN_MAX;
  const { errorOf, refOf, submit } = useCheckedForm(SupportOpenSchema, {
    topic,
    ...written,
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
      <CaseFields {...fields} errorOf={errorOf} refOf={refOf} />
      <StatusText message={send.error} />
    </Screen>
  );
}
