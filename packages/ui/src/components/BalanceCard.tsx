import { Pressable, View } from 'react-native';
import { size, space } from '../tokens';
import { Icon } from './Icon';
import { Text } from './Text';

export interface BalanceCardProps {
  /** Con el saldo tapado; quien lo usa lo recuerda. */
  hidden: boolean;
  onHiddenChange: (hidden: boolean) => void;
  label: string;
  amount: string;
  delta?: string;
  /** Una semana con más gastos que ingresos no se celebra en verde. */
  deltaTone?: 'success' | 'inkMuted';
  iban?: string;
  /** Cómo se lee el IBAN en voz alta («IBAN terminado en 4417»): los puntos no se leen bien. */
  ibanLabel?: string;
  hideLabel?: string;
  showLabel?: string;
  /** Lo que se oye en lugar del importe mientras está tapado. */
  hiddenLabel?: string;
}

/** Saldo a 44 px con cifras tabulares y botón para ocultarlo. */
export function BalanceCard({
  hidden,
  onHiddenChange,
  label,
  amount,
  delta,
  deltaTone = 'success',
  iban,
  ibanLabel,
  hideLabel = 'Ocultar',
  showLabel = 'Mostrar',
  hiddenLabel = 'Saldo oculto',
}: BalanceCardProps) {
  return (
    <View style={{ gap: space[2], paddingVertical: space[2] }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text variant="bodySm" tone="inkMuted" style={{ fontFamily: 'Geist_500Medium' }}>
          {label}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={hidden ? showLabel : hideLabel}
          onPress={() => onHiddenChange(!hidden)}
          style={{ minHeight: size.touch, flexDirection: 'row', alignItems: 'center', gap: 4 }}
        >
          <Icon name={hidden ? 'ver' : 'ocultar'} size={16} tone="inkMuted" />
          <Text variant="bodySm" tone="inkMuted" style={{ fontFamily: 'Geist_500Medium' }}>
            {hidden ? showLabel : hideLabel}
          </Text>
        </Pressable>
      </View>
      <Text variant="amountXl" accessibilityLabel={hidden ? hiddenLabel : amount}>
        {hidden ? '•••••' : amount}
      </Text>
      {delta && !hidden ? (
        <Text
          variant="body"
          tone={deltaTone}
          style={{ fontFamily: 'Geist_500Medium', fontVariant: ['tabular-nums'] }}
        >
          {delta}
        </Text>
      ) : null}
      {iban ? (
        <Text
          variant="mono"
          tone="inkSubtle"
          style={{ fontSize: 13 }}
          accessibilityLabel={hidden ? undefined : ibanLabel}
          accessibilityElementsHidden={hidden}
          importantForAccessibility={hidden ? 'no' : 'auto'}
        >
          {hidden ? '•••• ••••' : iban}
        </Text>
      ) : null}
    </View>
  );
}
