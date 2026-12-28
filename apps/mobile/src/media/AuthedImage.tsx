import { Icon, useTheme } from '@lumen/ui';
import { Image } from 'expo-image';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { View, type ImageStyle, type StyleProp } from 'react-native';
import { retryWait } from '@/api/useRetryWhile';
import { useVisibleRefresh } from '@/api/visible';
import { useAuthedSource } from './authedSource';

/** Lo que tarda una foto en aparecer al terminar de cargar. */
const FADE_MS = 220;
/** Veces que se vuelve a pedir sola una foto que falla: puede ser un corte, o que ya no exista. */
const RETRIES = 4;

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
 * El hueco de una foto que no ha llegado. La vuelve a pedir tras un rato (`wait`), al recargar la
 * pantalla y al volver a ella.
 */
function MissingImage({
  label,
  style,
  wait,
  retry,
}: Pick<AuthedImageProps, 'label' | 'style'> & { wait: number | null; retry: () => void }) {
  const { colors } = useTheme();
  const latest = useRef(retry);
  latest.current = retry;
  useEffect(() => {
    if (wait === null) return undefined;
    const timer = setTimeout(() => latest.current(), wait);
    return () => clearTimeout(timer);
  }, [wait]);
  useVisibleRefresh(async () => retry());
  const left = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (left.current) latest.current();
      return () => {
        left.current = true;
      };
    }, []),
  );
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

/**
 * Foto del servidor pedida con la sesión. Se guarda en el disco del móvil: la segunda vez que se ve
 * no se vuelve a bajar. Si no se puede cargar (borrada, sin conexión), ocupa su sitio un hueco con
 * un icono en vez de un bloque negro, y se vuelve a intentar.
 */
export function AuthedImage({ url, label, fit = 'cover', blur, style }: AuthedImageProps) {
  const { colors, reduceMotion } = useTheme();
  const source = useAuthedSource(url);
  const [failure, setFailure] = useState({ url: '', times: 0, shown: false });
  const times = failure.url === url ? failure.times : 0;
  if (times && failure.shown) {
    return (
      <MissingImage
        label={label}
        style={style}
        wait={times <= RETRIES ? retryWait(times - 1) : null}
        retry={() => setFailure((last) => ({ ...last, shown: false }))}
      />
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
      onError={() => setFailure({ url, times: times + 1, shown: true })}
      style={[{ backgroundColor: fit === 'cover' ? colors.surface1 : undefined }, style]}
    />
  );
}
