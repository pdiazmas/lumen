import type { PublicProfile } from '@lumen/contracts';
import { Button, Switch, Text, TextField, space } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { MessagingFallback } from '@/features/messaging/MessagingGate';
import { PeoplePicker } from '@/features/messaging/PeoplePicker';
import { useChatParams } from '@/features/messaging/useChatParams';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';

/** Plazo de los temporales al crear un grupo (m-msg-crear-grupo): 7 días. */
const WEEK = 604_800;

function NewGroup({ runtime }: { runtime: MessagingRuntime }) {
  const { t } = useTranslation();
  const { mode } = useChatParams();
  const [name, setName] = useState('');
  const [people, setPeople] = useState<PublicProfile[]>([]);
  const [disappearing, setDisappearing] = useState(false);
  const create = useAction(async () => {
    const id = await runtime.createGroup(
      mode,
      name.trim(),
      people.map((p) => p.accountId),
    );
    if (disappearing) await runtime.setTimer(id, mode, WEEK);
    router.replace({ pathname: '/mensajes/[id]', params: { id, modo: mode } });
  });
  const ready = name.trim() && people.length && !create.busy;

  return (
    <Screen
      header={<ScreenHeader title={t('messages.newGroup')} leading={<BackButton />} />}
      footer={
        <View style={{ gap: space[2] }}>
          {create.error ? <Text tone="danger">{create.error}</Text> : null}
          <Button
            label={t('messages.createGroup')}
            block
            onPress={ready ? () => void create.run() : undefined}
          />
        </View>
      }
    >
      <TextField
        label={t('messages.groupName')}
        value={name}
        onChangeText={setName}
        maxLength={100}
      />
      <ListSection title={t('messages.addPeople')}>
        <PeoplePicker people={people} onChange={setPeople} exclude={[runtime.accountId]} />
      </ListSection>
      <Switch
        label={t('messages.disappearing')}
        description={t('messages.disappearing7d')}
        value={disappearing}
        onChange={setDisappearing}
        last
      />
    </Screen>
  );
}

/** Nuevo grupo (m-msg-crear-grupo, MSG-02): nombre y personas; quien lo crea es administrador. */
export default function NuevoGrupo() {
  const { t } = useTranslation();
  const runtime = useMessaging((s) => s.runtime);
  return runtime ? (
    <NewGroup runtime={runtime} />
  ) : (
    <MessagingFallback title={t('messages.newGroup')} />
  );
}
