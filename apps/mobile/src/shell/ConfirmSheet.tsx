import { Button, Sheet, Text, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction, type ErrorMessages } from '@/api/useAction';

/** Confirmación antes de borrar: explica qué pasa y pide pulsar otra vez. */
export function ConfirmSheet({
  title,
  text,
  messages,
  onConfirm,
  onClose,
}: {
  title: string;
  text: string;
  /** Qué decir si falla por algo concreto de esta pantalla. */
  messages?: ErrorMessages;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const action = useAction(onConfirm, messages);
  return (
    <Sheet visible title={title} onClose={onClose}>
      <View style={{ gap: space[3] }}>
        <Text tone="inkMuted">{text}</Text>
        {action.error ? <Text tone="danger">{action.error}</Text> : null}
        <Button
          label={title}
          variant="solid"
          block
          loading={action.busy}
          onPress={() => void action.run()}
        />
        <Button label={t('common.cancel')} variant="ghost" block onPress={onClose} />
      </View>
    </Sheet>
  );
}
