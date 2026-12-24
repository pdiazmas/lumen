import type { ReactNode } from 'react';
import { View } from 'react-native';
import { useUiLabels } from '../labels';
import { useTheme } from '../theme';
import { radius, size } from '../tokens';
import { Icon } from './Icon';
import { Text } from './Text';

export interface AvatarProps {
  name: string;
  /** Foto (la app la carga con su sesión); sin ella, iniciales. */
  photo?: ReactNode;
  large?: boolean;
  /** Diámetro a medida (36 o 80 con `large` si no se da). */
  size?: number;
  /** Anillo de historia disponible (SOC-08). */
  story?: boolean;
  /** Anillo de historia con su estado: sin ver, vista o de mejores amigos. */
  ring?: AvatarRing | null;
  verified?: boolean;
}

export type AvatarRing = 'unseen' | 'seen' | 'close';

const RING_WIDTH = 2.5;
const RING_GAP = 2;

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

function tintOf(name: string, tints: string[]): string | undefined {
  let sum = 0;
  for (const char of name) sum += char.codePointAt(0) ?? 0;
  return tints[sum % tints.length];
}

export function Avatar({ name, photo, large, size: custom, story, ring, verified }: AvatarProps) {
  const { colors, skin } = useTheme();
  const d = custom ?? (large ? size.avatarLg : size.avatarSm);
  const labels = useUiLabels();
  const label = verified ? `${name}, ${labels.verified}` : name;
  const state = ring ?? (story && skin ? 'unseen' : null);
  // Con piel, quien no tiene foto lleva un fondo pastel propio (siempre el mismo para su nombre).
  const tint = skin && !photo ? tintOf(name, skin.avatarTints) : undefined;
  const fill = tint ?? colors.surface2;
  if (state) {
    const ringColor = {
      unseen: skin?.accent ?? colors.ink,
      seen: colors.borderStrong,
      close: skin?.close ?? colors.success,
    }[state];
    const inner = d - 8;
    return (
      <View
        accessible
        accessibilityRole="image"
        accessibilityLabel={label}
        style={{
          width: d,
          height: d,
          borderRadius: radius.full,
          borderWidth: RING_WIDTH,
          borderColor: ringColor,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View
          style={{
            width: inner,
            height: inner,
            borderRadius: radius.full,
            borderWidth: RING_GAP,
            borderColor: colors.surface0,
            backgroundColor: fill,
            overflow: 'hidden',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {photo ?? (
            <Text
              variant="label"
              maxFontSizeMultiplier={1}
              style={[
                { fontSize: Math.max(10, d * 0.32) },
                tint ? { color: skin?.avatarInk } : null,
              ]}
            >
              {initials(name)}
            </Text>
          )}
        </View>
      </View>
    );
  }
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
          backgroundColor: fill,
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
        <Text
          variant="label"
          maxFontSizeMultiplier={1}
          style={[
            { fontSize: custom ? Math.max(10, custom * 0.32) : large ? 26 : 13 },
            tint ? { color: skin?.avatarInk } : null,
          ]}
        >
          {initials(name)}
        </Text>
      )}
      {verified && !skin ? (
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
