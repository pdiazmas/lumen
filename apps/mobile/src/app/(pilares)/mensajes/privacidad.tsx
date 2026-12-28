import { Button, StatusText, ListItem, Sheet, Switch, Text, TextField } from '@lumen/ui';
import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { NewCodeFields } from '@/features/messaging/HiddenChatSwitch';
import { MessagingGate } from '@/features/messaging/MessagingGate';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessagingData } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { ListSection } from '@/shell/ListSection';
import { Screen, ScreenHeader } from '@/shell/Screen';

/** Cambiar el código de los chats ocultos (MSG-07): hace falta saber el actual. */
function ChangeCode({ runtime }: { runtime: MessagingRuntime }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [wrong, setWrong] = useState(false);
  const close = () => {
    setOpen(false);
    setCurrent('');
    setNext('');
    setWrong(false);
  };
  const save = useAction(async () => {
    if (await runtime.changeSecretCode(current, next)) close();
    else setWrong(true);
  });
  return (
    <>
      <ListItem title={t('messages.changeCode')} chevron onPress={() => setOpen(true)} />
      {open ? (
        <Sheet visible title={t('messages.changeCode')} onClose={close}>
          <TextField
            label={t('messages.currentCode')}
            value={current}
            onChangeText={setCurrent}
            secureTextEntry
            autoFocus
          />
          <NewCodeFields label={t('messages.newCode')} onChange={setNext} />
          <StatusText message={wrong ? t('messages.wrongCode') : null} />
          <StatusText message={save.error} />
          <Button
            label={t('messages.save')}
            block
            loading={save.busy}
            disabled={!current || !next}
            onPress={() => void save.run()}
          />
        </Sheet>
      ) : null}
    </>
  );
}

/** Quien no se acuerda del código no puede ver esos chats: solo borrarlos y empezar de nuevo. */
function ForgotCode({ runtime }: { runtime: MessagingRuntime }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <ListItem title={t('messages.forgotCode')} chevron onPress={() => setOpen(true)} />
      {open ? (
        <ConfirmSheet
          danger
          title={t('messages.forgotCodeTitle')}
          text={t('messages.forgotCodeText')}
          confirmLabel={t('messages.forgotCodeConfirm')}
          onClose={() => setOpen(false)}
          onConfirm={() => runtime.forgetSecretCode()}
        />
      ) : null}
    </>
  );
}

const readPreferences = (r: MessagingRuntime) => r.preferences();

/**
 * Privacidad de mensajes (m-msg-privacidad-msg, MSG-34). LUMEN no envía la última conexión ni el
 * estado en línea a nadie (D-41); las confirmaciones de lectura son recíprocas.
 */
export default function PrivacidadMensajes() {
  const { t } = useTranslation();
  const preferences = useMessagingData(useCallback(readPreferences, []));
  const nobody = <Text tone="inkMuted">{t('messages.nobody')}</Text>;
  return (
    <Screen header={<ScreenHeader title={t('messages.privacy')} leading={<BackButton />} />}>
      <ListSection title={t('messages.whoCanSee')}>
        <View>
          <ListItem title={t('messages.lastSeen')} trailing={nobody} />
          <ListItem title={t('messages.online')} trailing={nobody} last />
        </View>
      </ListSection>
      <Text tone="inkMuted">{t('messages.presenceNote')}</Text>
      <MessagingGate>
        {(runtime) => (
          <View>
            <Switch
              label={t('messages.readReceipts')}
              description={t('messages.readReceiptsSub')}
              value={preferences?.readReceipts ?? true}
              onChange={(v) => void runtime.setReadReceipts(v)}
            />
            {preferences?.secretCode ? (
              <>
                <ChangeCode runtime={runtime} />
                <ForgotCode runtime={runtime} />
              </>
            ) : null}
            <ListItem
              title={t('messages.blocked')}
              chevron
              last
              onPress={() => router.push('/privacidad/bloqueados')}
            />
          </View>
        )}
      </MessagingGate>
    </Screen>
  );
}
