import { Button, Sheet, Text, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';

/** Confirmación antes de borrar: explica qué pasa y pide pulsar otra vez. */
export function ConfirmSheet({
  title,
  text,
  confirmLabel = title,
  onConfirm,
  onClose,
}: {
  title: string;
  text: string;
  /** Texto corto del botón cuando el título lleva un nombre largo («Descartar»). */
  confirmLabel?: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const action = useAction(onConfirm);
  return (
    <Sheet visible title={title} onClose={onClose}>
      <View style={{ gap: space[3] }}>
        <Text tone="inkMuted">{text}</Text>
        {action.error ? <Text tone="danger">{action.error}</Text> : null}
        <Button
          label={confirmLabel}
          variant="solid"
          block
          loading={action.busy}
          onPress={() => void action.run()}
        />
        <Button label={t('common.goBack')} variant="ghost" block onPress={onClose} />
      </View>
    </Sheet>
  );
}
