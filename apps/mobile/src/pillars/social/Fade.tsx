import { useTheme } from '@lumen/ui';
import { View } from 'react-native';

/** Franjas finas de más a menos oscuras: un degradado suave sin dependencias nuevas. */
const STRIP_HEIGHT = 5;
const FADE_MAX = 0.8;

/** Oscurece un borde de la foto para que lo que va encima (título, autor, texto) se lea. */
export function Fade({ edge, height }: { edge: 'top' | 'bottom'; height: number }) {
  const { colors } = useTheme();
  const strips = Math.ceil(height / STRIP_HEIGHT);
  const steps = Array.from({ length: strips }, (_, i) => {
    const away = edge === 'top' ? i : strips - 1 - i;
    return FADE_MAX * ((strips - away) / strips) ** 2;
  });
  return (
    <View pointerEvents="none" style={{ position: 'absolute', [edge]: 0, left: 0, right: 0 }}>
      {steps.map((opacity) => (
        <View
          key={opacity}
          style={{
            height: height / strips,
            backgroundColor: colors.surface0,
            opacity,
          }}
        />
      ))}
    </View>
  );
}
