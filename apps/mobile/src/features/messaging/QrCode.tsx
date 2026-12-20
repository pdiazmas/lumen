import { colors, radius } from '@lumen/ui';
import QRCode from 'qrcode';
import { useMemo } from 'react';
import Svg, { Path } from 'react-native-svg';

const QUIET_ZONE = 2;

/**
 * Código QR dibujado con SVG, siempre oscuro sobre claro (los lectores no leen bien el invertido),
 * con los colores del tema claro sea cual sea el tema.
 */
export function QrCode({ value, size, label }: { value: string; size: number; label: string }) {
  const { path, cells } = useMemo(() => {
    const { modules } = QRCode.create(value, { errorCorrectionLevel: 'M' });
    let d = '';
    for (let y = 0; y < modules.size; y++)
      for (let x = 0; x < modules.size; x++)
        if (modules.get(y, x)) d += `M${x + QUIET_ZONE} ${y + QUIET_ZONE}h1v1h-1z`;
    return { path: d, cells: modules.size + QUIET_ZONE * 2 };
  }, [value]);
  return (
    <Svg
      width={size}
      height={size}
      viewBox={`0 0 ${cells} ${cells}`}
      accessibilityRole="image"
      accessibilityLabel={label}
      style={{
        backgroundColor: colors.light.surface0,
        alignSelf: 'center',
        borderRadius: radius.lg,
      }}
    >
      <Path d={path} fill={colors.light.ink} />
    </Svg>
  );
}
