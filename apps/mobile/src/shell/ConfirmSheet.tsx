import { Button, Sheet, Text, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';

/** Confirmación antes de borrar: explica qué pasa y pide pulsar otra vez. */
export function ConfirmSheet({
  title,
  text,
  confirmLabel = title,
  danger,
  onConfirm,
  onClose,
}: {
  title: string;
  text: string;
  /** Si el título es una pregunta, lo que hace el botón. */
  confirmLabel?: string;
  /** Borra algo que no se puede recuperar. */
  danger?: boolean;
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
          variant={danger ? 'danger' : 'solid'}
          block
          loading={action.busy}
          onPress={() => void action.run()}
        />
        <Button label={t('common.cancel')} variant="ghost" block onPress={onClose} />
      </View>
    </Sheet>
  );
}
