import type { ModeKey } from '@lumen/contracts';
import { Button, StatusText, Sheet, Switch, Text, TextField } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import type { MessagingRuntime } from '@/messaging/runtime';
import type { ChatSettings } from '@/messaging/store';

/** Largo mínimo del código secreto. */
export const MIN_CODE = 4;

interface HiddenChatSwitchProps {
  runtime: MessagingRuntime;
  chat: ChatSettings;
  mode: ModeKey;
  label: string;
  description?: string;
  last?: boolean;
}

/**
 * Ocultar un chat tras el código secreto (MSG-07). La primera vez se crea el código; se guarda
 * solo su hash.
 */
export function HiddenChatSwitch({
  runtime,
  chat,
  mode,
  label,
  description,
  last,
}: HiddenChatSwitchProps) {
  const { t } = useTranslation();
  const [creating, setCreating] = useState(false);
  const [code, setCode] = useState('');
  const toggle = useAction(async (hidden: boolean) => {
    if (hidden && !(await runtime.preferences()).secretCode) return setCreating(true);
    await runtime.setHidden(chat.peerId, mode, hidden);
  });
  const create = useAction(async () => {
    await runtime.setSecretCode(code);
    await runtime.setHidden(chat.peerId, mode, true);
    setCreating(false);
    setCode('');
  });
  return (
    <>
      <Switch
        label={label}
        description={description}
        value={chat.hidden}
        onChange={(v) => void toggle.run(v)}
        last={last}
      />
      {creating ? (
        <Sheet visible title={t('messages.setCode')} onClose={() => setCreating(false)}>
          <Text tone="inkMuted">{t('messages.setCodeText')}</Text>
          <TextField
            label={t('messages.secretCode')}
            value={code}
            onChangeText={setCode}
            secureTextEntry
            autoFocus
            help={t('messages.codeTooShort')}
          />
          <StatusText message={create.error} />
          <Button
            label={t('messages.save')}
            block
            onPress={code.length >= MIN_CODE && !create.busy ? () => void create.run() : undefined}
          />
        </Sheet>
      ) : null}
    </>
  );
}
