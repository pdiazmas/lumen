import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Button } from './Button';
import { KeyValue, Sheet } from './Sheet';
import { StatusText } from './StatusText';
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
  /** Por qué no se ha podido pagar. */
  error?: string | null;
  /** Aviso sobre los botones, para leerlo antes de decidir: precio final, desistimiento, próximo cobro… */
  note?: string;
  /** Una hoja que se abre encima, como la de confirmar la identidad. */
  children?: ReactNode;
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
  error,
  note,
  children,
}: PaymentSheetProps) {
  return (
    <Sheet
      visible={visible}
      title={title}
      onClose={onClose}
      busy={loading}
      footer={
        <>
          <StatusText message={error} />
          <Button label={confirmLabel} block onPress={onConfirm} loading={loading} />
          <Button
            label={cancelLabel}
            variant="secondary"
            block
            disabled={loading}
            onPress={onClose}
          />
        </>
      }
    >
      <Text variant="amountXl" align="center">
        {amount}
      </Text>
      <View>
        {details.map((d, i) => (
          <KeyValue key={d.label} label={d.label} value={d.value} last={i === details.length - 1} />
        ))}
      </View>
      {note ? (
        <Text variant="bodySm" align="center">
          {note}
        </Text>
      ) : null}
      {children}
    </Sheet>
  );
}
