import Svg, { Circle, Path } from 'react-native-svg';
import { logoData } from '../icons.generated';
import { useTheme } from '../theme';
import { colors as palette } from '../tokens';

/** Logotipo «lumen.»: letras en tinta y punto ámbar. Variante «mono» sin ámbar. */
export function Logo({ height = 28, mono = false }: { height?: number; mono?: boolean }) {
  const { colors } = useTheme();
  const [, , w, h] = logoData.viewBox.split(' ').map(Number) as [number, number, number, number];
  return (
    <Svg
      height={height}
      width={(height * w) / h}
      viewBox={logoData.viewBox}
      accessible
      accessibilityRole="image"
      accessibilityLabel="lumen"
    >
      {logoData.paths.map((d, i) => (
        <Path key={i} d={d} fill={colors.ink} />
      ))}
      <Circle {...logoData.dot} fill={mono ? colors.ink : palette.dark.brand} />
    </Svg>
  );
}
