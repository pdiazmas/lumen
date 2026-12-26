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
  /** Tocar el IBAN (verlo entero, copiarlo). */
  onIbanPress?: () => void;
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
  onIbanPress,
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
        <Pressable
          accessibilityRole={onIbanPress && !hidden ? 'button' : undefined}
          accessibilityLabel={hidden ? undefined : ibanLabel}
          accessibilityElementsHidden={hidden}
          importantForAccessibility={hidden ? 'no' : 'auto'}
          disabled={!onIbanPress || hidden}
          onPress={onIbanPress}
          style={{
            minHeight: onIbanPress ? size.touch : undefined,
            flexDirection: 'row',
            alignItems: 'center',
            alignSelf: 'flex-start',
            gap: space[1],
          }}
        >
          <Text variant="mono" tone="inkSubtle" style={{ fontSize: 13 }}>
            {hidden ? '•••• ••••' : iban}
          </Text>
          {onIbanPress && !hidden ? <Icon name="copiar" size={16} tone="inkMuted" /> : null}
        </Pressable>
      ) : null}
    </View>
  );
}
