import { KeyValue } from '@lumen/ui';
import { View } from 'react-native';

/** Pares de dato y valor (lm-kv) bajo un importe: fecha, concepto, referencia… */
export function Details({ rows }: { rows: { label: string; value: string }[] }) {
  return (
    <View>
      {rows.map((row, i) => (
        <KeyValue
          key={row.label}
          label={row.label}
          value={row.value}
          last={i === rows.length - 1}
        />
      ))}
    </View>
  );
}
