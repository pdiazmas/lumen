import { Icon, IconButton, Text, radius, space, useAnnouncement, useTheme } from '@lumen/ui';
import { createAudioPlayer } from 'expo-audio';
import { router, usePathname } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessibilityInfo, Animated, Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNewNotices } from '@/center/useNewNotices';
import { useMessaging } from '@/messaging/state';
import { inQuietHours, useNotificationPrefs } from '@/state/notificationPrefs';
import { usePreferences } from '@/state/preferences';
import { useSystemAccessibility } from '@/state/systemAccessibility';
import { haptic } from './haptics';

/** Lo que se queda a la vista el aviso antes de irse solo. */
const SHOWN_MS = 5_000;

const CENTER = '/notificaciones';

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

/** Android deja pedir más tiempo para leer lo que se va solo (WCAG 2.2.1). */
const readingTime = async (): Promise<number> =>
  Platform.OS === 'android'
    ? (await AccessibilityInfo.getRecommendedTimeoutMillis(SHOWN_MS).catch(() => 0)) || SHOWN_MS
    : SHOWN_MS;

/** La tarjeta de un aviso: baja, espera y se va. Cada aviso nuevo monta la suya. */
function BannerCard({ count, onGone }: { count: number; onGone: () => void }) {
  const { t } = useTranslation();
  const { colors, shadowSheet, reduceMotion } = useTheme();
  const insets = useSafeAreaInsets();
  const screenReader = useSystemAccessibility((s) => s.screenReader);
  /** Con el foco del teclado dentro no se quita: se perdería el sitio. */
  const [held, setHeld] = useState(false);
  const slide = useRef(new Animated.Value(0)).current;
  const leaving = useRef(false);
  const label = t('center.newNotices', { count });
  useAnnouncement(label);

  const move = useCallback(
    (toValue: number, done?: () => void) =>
      Animated.timing(slide, {
        toValue,
        duration: reduceMotion ? 0 : 220,
        useNativeDriver: true,
      }).start(({ finished }) => finished && done?.()),
    [slide, reduceMotion],
  );
  const hide = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    move(0, onGone);
  }, [move, onGone]);
  useEffect(() => move(1), [move]);
  useEffect(() => {
    // Quien usa lector de pantalla lo cierra o lo abre cuando quiere.
    if (held || screenReader) return undefined;
    let timer: ReturnType<typeof setTimeout>;
    let alive = true;
    void readingTime().then((ms) => {
      if (alive) timer = setTimeout(hide, ms);
    });
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [held, screenReader, hide]);

  return (
    <Animated.View
      pointerEvents="box-none"
      onAccessibilityEscape={hide}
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
      <View
        style={[
          {
            flexDirection: 'row',
            alignItems: 'center',
            borderRadius: radius.lg,
            backgroundColor: colors.surface2,
            borderWidth: 1,
            borderColor: colors.border,
          },
          { boxShadow: shadowSheet },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={label}
          accessibilityHint={t('center.newNoticesOpen')}
          accessibilityLiveRegion="polite"
          onFocus={() => setHeld(true)}
          onBlur={() => setHeld(false)}
          onPress={() => {
            // Un segundo toque mientras se esconde no abre el centro otra vez.
            if (leaving.current) return;
            hide();
            router.navigate(CENTER);
          }}
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            gap: space[3],
            padding: space[3],
          }}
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
        {screenReader ? (
          <IconButton icon="cerrar" label={t('common.close')} onPress={hide} />
        ) : null}
      </View>
    </Animated.View>
  );
}

/**
 * Aviso dentro de la app (TRV-04): cuando llega algo nuevo mientras se usa LUMEN, baja una tarjeta
 * desde arriba, con vibración y un sonido corto, que lleva al centro de avisos. Solo dice cuántos
 * hay: el detalle se lee dentro. En «No molestar» solo pasan los de seguridad.
 */
export function NoticeBanner() {
  const sounds = usePreferences((s) => s.sounds);
  // En el propio centro la lista se pone al día sola: anunciarla encima sobra.
  const inCenter = usePathname() === CENTER;
  const [shown, setShown] = useState<{ count: number; key: number } | null>(null);
  useNewNotices((fresh) => {
    if (inCenter) return;
    const quiet = useNotificationPrefs.getState().prefs?.quietHours && inQuietHours();
    const passing = quiet ? fresh.filter(({ topic }) => topic === 'seguridad') : fresh;
    if (!passing.length) return;
    setShown((before) => ({ count: passing.length, key: (before?.key ?? 0) + 1 }));
    haptic.success();
    // Con una llamada en marcha solo vibra: en iOS, otro sonido le quitaría el audio.
    if (sounds && !useMessaging.getState().calls?.call) chime();
  });
  const gone = useCallback(() => setShown(null), []);
  return shown ? <BannerCard key={shown.key} count={shown.count} onGone={gone} /> : null;
}
