import { Button, Sheet, StatusText, Text, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';

/** Confirmación antes de borrar: explica qué pasa y pide pulsar otra vez. */
export function ConfirmSheet({
  title,
  text,
  cancelLabel,
  onConfirm,
  onClose,
}: {
  title: string;
  text: string;
  /** La salida, si «Cancelar» se confunde con lo que se confirma (cancelar un pedido). */
  cancelLabel?: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const action = useAction(onConfirm);
  return (
    <Sheet visible title={title} onClose={onClose}>
      <View style={{ gap: space[3] }}>
        <Text tone="inkMuted">{text}</Text>
        <StatusText message={action.error} />
        <Button
          label={title}
          variant="solid"
          block
          loading={action.busy}
          onPress={() => void action.run()}
        />
        <Button label={cancelLabel ?? t('common.cancel')} variant="ghost" block onPress={onClose} />
      </View>
    </Sheet>
  );
}
