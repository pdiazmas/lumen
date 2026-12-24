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
  /** Por qué no se ha podido pagar. */
  error?: string | null;
  /** La salida de ese fallo: recargar, abrir la cuenta… */
  errorAction?: { label: string; onPress: () => void };
  /** Aviso bajo los botones: precio final, desistimiento, próximo cobro… */
  note?: string;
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
  errorAction,
  note,
}: PaymentSheetProps) {
  // Mientras se cobra no se puede cerrar: al volver la respuesta ya no habría dónde enseñarla.
  const close = loading ? () => undefined : onClose;
  return (
    <Sheet visible={visible} title={title} onClose={close}>
      <Text variant="amountXl" align="center">
        {amount}
      </Text>
      <View>
        {details.map((d, i) => (
          <KeyValue key={d.label} label={d.label} value={d.value} last={i === details.length - 1} />
        ))}
      </View>
      {error ? (
        <Text tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}
      {errorAction ? (
        <Button
          label={errorAction.label}
          variant="secondary"
          block
          onPress={errorAction.onPress}
        />
      ) : null}
      <View style={{ gap: space[2] }}>
        <Button label={confirmLabel} block onPress={onConfirm} loading={loading} />
        <Button label={cancelLabel} variant="secondary" block onPress={loading ? undefined : close} />
      </View>
      {note ? (
        <Text variant="bodySm" tone="inkMuted" align="center">
          {note}
        </Text>
      ) : null}
    </Sheet>
  );
}
