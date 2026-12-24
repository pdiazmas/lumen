import Svg, { Path } from 'react-native-svg';
import { skinIconPaths } from '../skinIcons';
import { useTheme } from '../theme';
import { svgA11y } from './svgA11y';

/** Insignia de cuenta verificada junto al nombre: sello relleno con la marca de comprobado. */
export function VerifiedBadge({ size = 14, label }: { size?: number; label: string }) {
  const { colors, skin } = useTheme();
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" {...svgA11y(label)}>
      <Path d={skinIconPaths.verificado} fill={skin?.primary ?? colors.verified} />
      <Path
        d="m8.5 12 2.5 2.5 4.5-5"
        fill="none"
        stroke={colors.onAccent}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
