import { useTheme } from '@lumen/ui';
import { View } from 'react-native';

/** Franjas finas de más a menos oscuras: un degradado suave sin dependencias nuevas. */
const FADE_STRIPS = 16;
const FADE_MAX = 0.8;
const FADE_STEPS = Array.from(
  { length: FADE_STRIPS },
  (_, i) => FADE_MAX * ((FADE_STRIPS - i) / FADE_STRIPS) ** 2,
);

/** Oscurece un borde de la foto para que lo que va encima (título, autor, texto) se lea. */
export function Fade({ edge, height }: { edge: 'top' | 'bottom'; height: number }) {
  const { colors } = useTheme();
  const steps = edge === 'top' ? FADE_STEPS : [...FADE_STEPS].reverse();
  return (
    <View pointerEvents="none" style={{ position: 'absolute', [edge]: 0, left: 0, right: 0 }}>
      {steps.map((opacity) => (
        <View
          key={opacity}
          style={{
            height: height / FADE_STRIPS,
            backgroundColor: colors.surface0,
            opacity,
          }}
        />
      ))}
    </View>
  );
}
