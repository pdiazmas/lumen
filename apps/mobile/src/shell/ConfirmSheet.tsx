import { Button, Sheet, Text, space } from '@lumen/ui';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';

/** Confirmación antes de borrar: explica qué pasa y pide pulsar otra vez. */
export function ConfirmSheet({
  title,
  text,
  cancelLabel,
  danger = false,
  onConfirm,
  onClose,
}: {
  title: string;
  text: string;
  /** Si lo que se confirma ya es cancelar algo, «Cancelar» a secas se confunde. */
  cancelLabel?: string;
  /** Lo que no tiene vuelta atrás se confirma en rojo. */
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
          label={title}
          variant={danger ? 'danger' : 'solid'}
          block
          loading={action.busy}
          onPress={() => void action.run()}
        />
        <Button label={cancelLabel ?? t('common.cancel')} variant="ghost" block onPress={onClose} />
      </View>
    </Sheet>
  );
}
