import { Icon, useTheme } from '@lumen/ui';
import { useRef, useState } from 'react';
import { Animated, View, type ImageStyle, type StyleProp } from 'react-native';
import { useAuthedSource } from './authedSource';

/** Lo que tarda una foto en aparecer al terminar de cargar. */
const FADE_MS = 220;
/** No parte de cero: una foto del todo transparente no existe para el lector de pantalla. */
const FADE_FROM = 0.3;

export interface AuthedImageProps {
  url: string;
  label?: string;
  /** `contain` enseña la foto entera (pantalla completa); por defecto llena su hueco. */
  fit?: 'cover' | 'contain';
  style?: StyleProp<ImageStyle>;
}

/**
 * Foto del servidor pedida con la sesión (en web, bajada antes con ella). Si no se puede cargar
 * (borrada, sin conexión), ocupa su sitio un hueco con un icono en vez de un bloque negro.
 */
export function AuthedImage({ url, label, fit = 'cover', style }: AuthedImageProps) {
  const { colors, reduceMotion } = useTheme();
  const source = useAuthedSource(url);
  const opacity = useRef(new Animated.Value(FADE_FROM)).current;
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
    <Animated.Image
      source={source ?? undefined}
      accessible={!!label}
      accessibilityLabel={label}
      resizeMode={fit}
      onLoad={() => {
        if (reduceMotion) return opacity.setValue(1);
        Animated.timing(opacity, { toValue: 1, duration: FADE_MS, useNativeDriver: true }).start();
      }}
      onError={() => setFailedUrl(url)}
      // Mientras llega la foto se ve su hueco; al llegar aparece suave en vez de de golpe.
      style={[
        { backgroundColor: fit === 'cover' ? colors.surface1 : undefined },
        style,
        { opacity },
      ]}
    />
  );
}
