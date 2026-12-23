import { Icon, useTheme } from '@lumen/ui';
import { Image } from 'expo-image';
import { useState } from 'react';
import { View, type ImageStyle, type StyleProp } from 'react-native';
import { useAuthedSource } from './authedSource';

/** Lo que tarda una foto en aparecer al terminar de cargar. */
const FADE_MS = 220;

export interface AuthedImageProps {
  url: string;
  label?: string;
  /** `contain` enseña la foto entera (pantalla completa); por defecto llena su hueco. */
  fit?: 'cover' | 'contain';
  /** Difuminado, para usar la foto de fondo de sí misma. */
  blur?: number;
  style?: StyleProp<ImageStyle>;
}

/**
 * Foto del servidor pedida con la sesión. Se guarda en el disco del móvil: la segunda vez que se ve
 * no se vuelve a bajar. Si no se puede cargar (borrada, sin conexión), ocupa su sitio un hueco con
 * un icono en vez de un bloque negro.
 */
export function AuthedImage({ url, label, fit = 'cover', blur, style }: AuthedImageProps) {
  const { colors, reduceMotion } = useTheme();
  const source = useAuthedSource(url);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  if (failedUrl === url) {
    return (
      <View
        accessible={!!label}
        accessibilityLabel={label}
        style={[
          style as StyleProp<ImageStyle>,
          { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface2 },
        ]}
      >
        <Icon name="galeria" tone="inkSubtle" />
      </View>
    );
  }
  return (
    <Image
      source={source}
      accessible={!!label}
      accessibilityLabel={label}
      contentFit={fit}
      blurRadius={blur}
      cachePolicy="disk"
      // La clave es la dirección: renovar la sesión no obliga a bajar la foto otra vez.
      recyclingKey={url}
      // Mientras llega la foto se ve su hueco; al llegar aparece suave en vez de de golpe.
      transition={reduceMotion ? 0 : FADE_MS}
      onError={() => setFailedUrl(url)}
      style={[{ backgroundColor: fit === 'cover' ? colors.surface1 : undefined }, style]}
    />
  );
}
