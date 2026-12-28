import Svg, { Circle, Ellipse, Line, Path, Polygon, Polyline, Rect } from 'react-native-svg';
import { iconData } from '../icons.generated';
import { skinExtraIcons, skinIconFallback, type SkinIconName } from '../skin';
import { useTheme } from '../theme';
import { svgA11y } from './svgA11y';
import { size as sizes, type ColorToken } from '../tokens';

export type IconName = keyof typeof iconData;
/** Los iconos de LUMEN y los que solo tiene la piel de Órbita (rejilla, menú, crear…). */
export type AnyIconName = IconName | SkinIconName;

const isExtra = (name: AnyIconName): name is SkinIconName =>
  name in skinExtraIcons && !(name in iconData);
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
  name: AnyIconName;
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
  strokeWidth,
  solid,
  label,
}: IconProps) {
  const { colors, skin } = useTheme();
  const stroke = color ?? colors[tone];
  const extra = isExtra(name);
  const skinPath = skin ? (extra ? skinExtraIcons[name] : skin.icons[name]) : undefined;
  const base: IconName = extra ? skinIconFallback[name] : name;
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={solid ? stroke : 'none'}
      stroke={stroke}
      strokeWidth={strokeWidth ?? (skin ? (name === 'mas' ? 3.4 : skin.iconStroke) : 2)}
      strokeLinecap="round"
      strokeLinejoin="round"
      {...svgA11y(label)}
      testID={`icon-${name}`}
    >
      {skinPath ? (
        <Path d={skinPath} />
      ) : (
        iconData[base].map((el, i) => {
          const El = elements[el.type as keyof typeof elements];
          return <El key={i} {...(el.attrs as Record<string, string>)} />;
        })
      )}
    </Svg>
  );
}
