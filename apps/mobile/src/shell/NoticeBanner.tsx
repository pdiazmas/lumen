import { Icon, Text, radius, space, useTheme } from '@lumen/ui';
import { createAudioPlayer } from 'expo-audio';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Animated, AppState, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { centerApi } from '@/center/api';
import { useMessaging } from '@/messaging/state';
import { usePreferences } from '@/state/preferences';
import { haptic } from './haptics';

/** Cada cuánto se mira si hay avisos nuevos con la app abierta. */
const POLL_MS = 45_000;
/** Lo que se queda a la vista el aviso antes de irse solo. */
const SHOWN_MS = 5_000;

// Los sonidos se cargan como recurso del paquete.
const CHIME: number = require('../../assets/sounds/notice.wav');

function chime() {
  try {
    const player = createAudioPlayer(CHIME);
    player.play();
    setTimeout(() => player.remove(), 2_000);
  } catch {
    // Sin audio disponible, el aviso se ve y vibra igual.
  }
}

interface Snapshot {
  unread: number;
  /** Fecha del aviso más reciente: sube aunque el aviso nuevo se agrupe con uno ya sin leer. */
  latest: string;
}

/** Cuántos avisos nuevos hay entre dos lecturas; al menos uno si solo ha cambiado la fecha. */
export function freshNotices(before: Snapshot, now: Snapshot): number {
  if (now.unread > before.unread) return now.unread - before.unread;
  return now.unread > 0 && now.latest > before.latest ? 1 : 0;
}

/** Mira al abrir y de vez en cuando qué avisos hay sin ver, y avisa de los que han llegado desde la última vez. */
function useNewNotices(onNew: (count: number) => void) {
  const seen = useRef<Snapshot | null>(null);
  const notify = useRef(onNew);
  notify.current = onNew;
  useEffect(() => {
    const check = async () => {
      if (AppState.currentState !== 'active') return;
      const { unread, notices } = await centerApi.notices();
      const now = { unread, latest: notices.reduce((max, n) => (n.at > max ? n.at : max), '') };
      const before = seen.current;
      seen.current = now;
      // La primera lectura solo fija el punto de partida.
      const fresh = before ? freshNotices(before, now) : 0;
      if (fresh) notify.current(fresh);
    };
    const run = () => void check().catch(() => undefined);
    run();
    const timer = setInterval(run, POLL_MS);
    const sub = AppState.addEventListener('change', (state) => state === 'active' && run());
    return () => {
      clearInterval(timer);
      sub.remove();
    };
  }, []);
}

/**
 * Aviso dentro de la app (TRV-04): cuando llega algo nuevo mientras se usa LUMEN, baja una tarjeta
 * desde arriba, con vibración y un sonido corto, que lleva al centro de avisos. Solo dice cuántos
 * hay: el detalle se lee dentro.
 */
export function NoticeBanner() {
  const { t } = useTranslation();
  const { colors, shadowSheet, reduceMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const sounds = usePreferences((s) => s.sounds);
  const [count, setCount] = useState(0);
  const slide = useRef(new Animated.Value(0)).current;
  const move = (toValue: number, done?: () => void) =>
    Animated.timing(slide, {
      toValue,
      duration: reduceMotion ? 0 : 220,
      useNativeDriver: true,
    }).start(done);
  const hide = () => move(0, () => setCount(0));
  useNewNotices((fresh) => {
    setCount(fresh);
    haptic.success();
    // Con una llamada en marcha solo vibra: en iOS, otro sonido le quitaría el audio.
    if (sounds && !useMessaging.getState().calls?.call) chime();
  });
  useEffect(() => {
    if (!count) return undefined;
    move(1);
    const timer = setTimeout(hide, SHOWN_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al llegar un aviso
  }, [count]);
  if (!count) return null;
  const label = t('center.newNotices', { count });
  return (
    <Animated.View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        top: insets.top + space[2],
        left: space[4],
        right: space[4],
        // Parte de 0,3: una opacidad 0 cuenta como oculto para los lectores y las pruebas.
        opacity: slide.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }),
        transform: [
          { translateY: slide.interpolate({ inputRange: [0, 1], outputRange: [-80, 0] }) },
        ],
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityLiveRegion="polite"
        onPress={() => {
          hide();
          router.push('/notificaciones');
        }}
        style={[
          {
            flexDirection: 'row',
            alignItems: 'center',
            gap: space[3],
            padding: space[3],
            borderRadius: radius.lg,
            backgroundColor: colors.surface2,
            borderWidth: 1,
            borderColor: colors.border,
          },
          { boxShadow: shadowSheet },
        ]}
      >
        <View
          style={{
            width: 36,
            height: 36,
            borderRadius: 18,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: colors.brand,
          }}
        >
          <Icon name="notificacion" size={20} color={colors.brandInk} />
        </View>
        <View style={{ flex: 1 }}>
          <Text variant="label">{label}</Text>
          <Text variant="bodySm" tone="inkMuted">
            {t('center.newNoticesOpen')}
          </Text>
        </View>
      </Pressable>
    </Animated.View>
  );
}
