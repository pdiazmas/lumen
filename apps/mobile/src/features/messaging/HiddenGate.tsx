import type { ModeKey } from '@lumen/contracts';
import { Button, StatusText, Text, TextField, space } from '@lumen/ui';
import { useCallback, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';

/**
 * Un chat oculto pide su código también si se llega por otro camino: buscando a la persona, desde un
 * aviso o desde su ficha (MSG-07).
 */
export function HiddenGate({
  runtime,
  peerId,
  mode,
  children,
}: {
  runtime: MessagingRuntime;
  peerId: string;
  mode: ModeKey;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const [code, setCode] = useState('');
  const [wrong, setWrong] = useState(false);
  const read = useCallback(async (r: MessagingRuntime) => r.isHidden(peerId, mode), [peerId, mode]);
  const locked = useMessagingData(read);
  const open = useAction(async () => {
    setWrong(!(await runtime.reveal(code)));
    setCode('');
  });
  // Mientras no se sabe si está oculto, no se enseña nada.
  if (locked === null) return null;
  if (!locked) return children;
  return (
    <Screen header={<ScreenHeader title={t('messages.hiddenChat')} leading={<BackButton />} />}>
      <View style={{ gap: space[3] }}>
        <Text tone="inkMuted">{t('messages.hiddenChatText')}</Text>
        <TextField
          label={t('messages.secretCode')}
          value={code}
          onChangeText={setCode}
          secureTextEntry
          autoFocus
        />
        <StatusText message={wrong ? t('messages.wrongCode') : null} />
        <Button
          label={t('messages.show')}
          block
          loading={open.busy}
          onPress={code ? () => void open.run() : undefined}
        />
      </View>
    </Screen>
  );
}
