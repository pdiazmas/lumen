import Svg, { Circle, Ellipse, Line, Path, Polygon, Polyline, Rect } from 'react-native-svg';
import { iconData } from '../icons.generated';
import { useTheme } from '../theme';
import { size as sizes, type ColorToken } from '../tokens';

export type IconName = keyof typeof iconData;
export const iconNames = Object.keys(iconData) as IconName[];

const elements = {
  path: Path,
  circle: Circle,
  rect: Rect,
  line: Line,
  polyline: Polyline,
  polygon: Polygon,
  ellipse: Ellipse,
};

export interface IconProps {
  name: IconName;
  size?: number;
  tone?: ColorToken;
  color?: string;
  strokeWidth?: number;
  /** Relleno del color del trazo: estado activo (me gusta dado, guardado). */
  solid?: boolean;
  /** Texto para lectores de pantalla. Sin él, el icono es decorativo. */
  label?: string;
}

/** Iconos LUMEN: 24 px, trazo 2, color del texto (currentColor). */
export function Icon({
  name,
  size = sizes.icon,
  tone = 'ink',
  color,
  strokeWidth = 2,
  solid,
  label,
}: IconProps) {
  const { colors } = useTheme();
  const stroke = color ?? colors[tone];
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={solid ? stroke : 'none'}
      stroke={stroke}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      accessible={!!label}
      accessibilityLabel={label}
      accessibilityElementsHidden={!label}
      importantForAccessibility={label ? 'yes' : 'no-hide-descendants'}
      testID={`icon-${name}`}
    >
      {iconData[name].map((el, i) => {
        const El = elements[el.type as keyof typeof elements];
        return <El key={i} {...(el.attrs as Record<string, string>)} />;
      })}
    </Svg>
  );
}
