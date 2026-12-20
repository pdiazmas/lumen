import { View } from 'react-native';
import { space } from '../tokens';
import { Button } from './Button';
import { KeyValue, Sheet } from './Sheet';
import { Text } from './Text';

export interface PaymentSheetProps {
  visible: boolean;
  title: string;
  amount: string;
  /** Detalles obligatorios: quién cobra, concepto, desde qué cuenta, comisión… */
  details: { label: string; value: string }[];
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onClose: () => void;
  loading?: boolean;
}

/** Hoja de pago: única vía para mover dinero desde cualquier pilar (regla 3 de AGENTS.md). */
export function PaymentSheet({
  visible,
  title,
  amount,
  details,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onClose,
  loading,
}: PaymentSheetProps) {
  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      <Text variant="amountXl" align="center">
        {amount}
      </Text>
      <View>
        {details.map((d, i) => (
          <KeyValue key={d.label} label={d.label} value={d.value} last={i === details.length - 1} />
        ))}
      </View>
      <View style={{ gap: space[2] }}>
        <Button label={confirmLabel} block onPress={onConfirm} loading={loading} />
        <Button label={cancelLabel} variant="secondary" block onPress={onClose} />
      </View>
    </Sheet>
  );
}
