import { Button, Sheet, Text, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { ErrorText } from './ErrorText';

/** Confirmación antes de borrar: explica qué pasa y pide pulsar otra vez. */
export function ConfirmSheet({
  title,
  text,
  onConfirm,
  onClose,
}: {
  title: string;
  text: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const action = useAction(onConfirm);
  return (
    <Sheet visible title={title} onClose={onClose}>
      <View style={{ gap: space[3] }}>
        <Text tone="inkMuted">{text}</Text>
        {action.error ? <ErrorText>{action.error}</ErrorText> : null}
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
