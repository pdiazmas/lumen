import { Icon, useTheme } from '@lumen/ui';
import { useState } from 'react';
import { Image, View, type ImageStyle, type StyleProp } from 'react-native';
import { useAuthedSource } from './authedSource';

export interface AuthedImageProps {
  url: string;
  label?: string;
  style?: StyleProp<ImageStyle>;
}

/**
 * Foto del servidor pedida con la sesión (en web, bajada antes con ella). Si no se puede cargar
 * (borrada, sin conexión), ocupa su sitio un hueco con un icono en vez de un bloque negro.
 */
export function AuthedImage({ url, label, style }: AuthedImageProps) {
  const { colors } = useTheme();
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
      source={source ?? undefined}
      accessible={!!label}
      accessibilityLabel={label}
      resizeMode="cover"
      onError={() => setFailedUrl(url)}
      style={style}
    />
  );
}
