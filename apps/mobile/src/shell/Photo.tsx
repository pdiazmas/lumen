import { radius, useTheme } from '@lumen/ui';
import { Image } from 'expo-image';
import type { DimensionValue } from 'react-native';

/** Lo que tarda una foto en aparecer. */
const FADE_MS = 180;
/** Lado de las miniaturas cuadradas: en una fila de lista y en una tarjeta. */
const THUMB = { sm: 48, lg: 64 } as const;
/** Una foto de algo que ahora no está disponible (local cerrado) se ve apagada. */
const DIMMED = 0.45;

export interface PhotoProps {
  /** Una foto de `shell/photos`. */
  source: number;
  /** Miniatura cuadrada. Sin ella, la foto es una portada a lo ancho. */
  thumb?: keyof typeof THUMB;
  /** Alto de la portada. */
  height?: number;
  dimmed?: boolean;
  /** `none` cuando el marco que la contiene ya recorta las esquinas. */
  rounded?: 'md' | 'lg' | 'none';
}

/**
 * Foto de ambiente de la app: miniatura cuadrada o portada. Es decorativa (el nombre va siempre al
 * lado en texto), así que los lectores de pantalla la saltan.
 */
export function Photo({ source, thumb, height = 132, dimmed, rounded = 'md' }: PhotoProps) {
  const { colors, reduceMotion } = useTheme();
  const side = thumb ? THUMB[thumb] : undefined;
  const width: DimensionValue = side ?? '100%';
  return (
    <Image
      source={source}
      contentFit="cover"
      transition={reduceMotion ? 0 : FADE_MS}
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no"
      style={{
        width,
        height: side ?? height,
        borderRadius: rounded === 'none' ? 0 : radius[rounded],
        backgroundColor: colors.surface2,
        opacity: dimmed ? DIMMED : 1,
      }}
    />
  );
}
