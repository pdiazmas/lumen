import { Text, fontFamily, size, space, useTheme } from '@lumen/ui';
import { Pressable, View } from 'react-native';
import { haptic } from './haptics';

/**
 * Pestañas de texto dentro de la cabecera, en el sitio del título: cambian lo que enseña la
 * pantalla sin gastar otra fila (los modos del feed de Social).
 */
export function HeaderTabs<K extends string>({
  items,
  active,
  onChange,
  label,
}: {
  items: { key: K; label: string }[];
  active: K;
  onChange: (key: K) => void;
  /** Qué eligen las pestañas, para el lector de pantalla. */
  label: string;
}) {
  const { colors } = useTheme();
  return (
    <View
      accessibilityRole="tablist"
      accessibilityLabel={label}
      style={{ flexDirection: 'row', flexShrink: 1, gap: space[4] }}
    >
      {items.map((item) => {
        const selected = item.key === active;
        return (
          <Pressable
            key={item.key}
            accessibilityRole="tab"
            accessibilityLabel={item.label}
            accessibilityState={{ selected }}
            aria-selected={selected}
            // Con letra grande, mantener pulsado enseña la pestaña en grande (iOS).
            accessibilityShowsLargeContentViewer
            accessibilityLargeContentTitle={item.label}
            onPress={() => {
              if (selected) return;
              haptic.select();
              onChange(item.key);
            }}
            style={{ minHeight: size.touch, flexShrink: 1, justifyContent: 'center' }}
          >
            <Text
              numberOfLines={1}
              // En un móvil estrecho o con letra grande se encogen antes que pisar el botón de al lado.
              adjustsFontSizeToFit
              minimumFontScale={0.75}
              maxFontSizeMultiplier={1.3}
              style={{
                fontSize: 17,
                lineHeight: 22,
                fontFamily: fontFamily('sans', selected ? '700' : '500'),
                color: selected ? colors.ink : colors.inkMuted,
              }}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
