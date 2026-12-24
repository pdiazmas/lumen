import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { size, space } from '../tokens';
import { Icon } from './Icon';
import { Text } from './Text';

export interface BalanceCardProps {
  label: string;
  amount: string;
  delta?: string;
  iban?: string;
  /** Cómo se lee el IBAN en voz alta («IBAN terminado en 4417»): los puntos no se leen bien. */
  ibanLabel?: string;
  hideLabel?: string;
  showLabel?: string;
}

/** Saldo a 44 px con cifras tabulares y botón para ocultarlo. */
export function BalanceCard({
  label,
  amount,
  delta,
  iban,
  ibanLabel,
  hideLabel = 'Ocultar',
  showLabel = 'Mostrar',
}: BalanceCardProps) {
  const [hidden, setHidden] = useState(false);
  return (
    <View style={{ gap: space[2], paddingVertical: space[2] }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text variant="bodySm" tone="inkMuted" style={{ fontFamily: 'Geist_500Medium' }}>
          {label}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={hidden ? showLabel : hideLabel}
          onPress={() => setHidden((h) => !h)}
          style={{ minHeight: size.touch, flexDirection: 'row', alignItems: 'center', gap: 4 }}
        >
          <Icon name={hidden ? 'ver' : 'ocultar'} size={16} tone="inkMuted" />
          <Text variant="bodySm" tone="inkMuted" style={{ fontFamily: 'Geist_500Medium' }}>
            {hidden ? showLabel : hideLabel}
          </Text>
        </Pressable>
      </View>
      <Text variant="amountXl" accessibilityLabel={hidden ? 'Saldo oculto' : amount}>
        {hidden ? '•••••' : amount}
      </Text>
      {delta && !hidden ? (
        <Text
          variant="body"
          tone="success"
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
