import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useTheme } from '../theme';
import { radius, size } from '../tokens';
import { Icon } from './Icon';
import { Text } from './Text';

export interface AvatarProps {
  name: string;
  /** Foto (la app la carga con su sesión); sin ella, iniciales. */
  photo?: ReactNode;
  large?: boolean;
  /** Anillo de historia disponible (SOC-08). */
  story?: boolean;
  verified?: boolean;
}

export function initials(name: string): string {
  return (
    name
      .split(/\s+/)
      // «(agente)» o «@marta»: la inicial es la primera letra o cifra, no el signo.
      .map((word) => word.replace(/^[^\p{L}\p{N}]+/u, ''))
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0]!.toUpperCase())
      .join('')
  );
}

export function Avatar({ name, photo, large, story, verified }: AvatarProps) {
  const { colors } = useTheme();
  const d = large ? size.avatarLg : size.avatarSm;
  const label = verified ? `${name}, verificado` : name;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label}
      style={[
        {
          width: d,
          height: d,
          borderRadius: radius.full,
          backgroundColor: colors.surface2,
          alignItems: 'center',
          justifyContent: 'center',
        },
        story ? { borderWidth: 2, borderColor: colors.ink, padding: 2 } : null,
      ]}
    >
      {photo ? (
        <View
          style={{ width: '100%', height: '100%', borderRadius: radius.full, overflow: 'hidden' }}
        >
          {photo}
        </View>
      ) : (
        // El círculo no crece con el texto del sistema: las iniciales tampoco.
        <Text variant="label" maxFontSizeMultiplier={1} style={{ fontSize: large ? 26 : 13 }}>
          {initials(name)}
        </Text>
      )}
      {verified ? (
        <View
          style={{
            position: 'absolute',
            right: -3,
            bottom: -3,
            width: 18,
            height: 18,
            borderRadius: radius.full,
            backgroundColor: colors.surface0,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Icon name="verificado" size={13} tone="verified" />
        </View>
      ) : null}
    </View>
  );
}
