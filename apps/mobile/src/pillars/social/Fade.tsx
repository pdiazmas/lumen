import { useTheme } from '@lumen/ui';
import { useId } from 'react';
import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

const FADE_MAX = 0.8;
/** Se aclara deprisa al principio y despacio al final: en línea recta se vería dónde acaba. */
const STOPS = [0, 0.25, 0.5, 0.75, 1].map((offset) => ({
  offset,
  opacity: FADE_MAX * (1 - offset) ** 2,
}));

/** Oscurece un borde de la foto para que lo que va encima (título, autor, texto) se lea. */
export function Fade({ edge, height }: { edge: 'top' | 'bottom'; height: number }) {
  const { colors } = useTheme();
  const id = `fade${useId().replace(/\W/g, '')}`;
  const [from, to] = edge === 'top' ? ['0', '1'] : ['1', '0'];
  return (
    <View
      pointerEvents="none"
      // Un punto por fuera: con un alto con decimales asomaba una línea clara en el borde.
      style={{ position: 'absolute', [edge]: -1, left: 0, right: 0, height: height + 1 }}
    >
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0" x2="0" y1={from} y2={to}>
            {STOPS.map(({ offset, opacity }) => (
              <Stop
                key={offset}
                offset={offset}
                stopColor={colors.surface0}
                stopOpacity={opacity}
              />
            ))}
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
    </View>
  );
}
