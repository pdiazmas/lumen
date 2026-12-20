import { Button, Sheet, Text, space } from '@lumen/ui';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';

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
  const action = useAction(onConfirm);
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
      </View>
    </Sheet>
  );
}
