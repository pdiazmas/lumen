import type { Media } from '@lumen/contracts';
import { space, useTheme } from '@lumen/ui';
import { useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, PanResponder, Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HEADER_MIN_HEIGHT } from '@/shell/Screen';
import { Fade } from './ImmersiveFeed';
import { MediaImage } from './MediaImage';
import { MediaView } from './MediaView';

/** Cuánto hay que arrastrar hacia abajo para cerrar, y desde cuánto cuenta como arrastre. */
const CLOSE_DRAG = 80;
const DRAG_START = 12;
/** Alto del oscurecido de abajo, bajo los stickers y la respuesta. */
const FOOT_FADE = 260;

/**
 * Una historia a pantalla completa: la foto o el vídeo llenan la pantalla, y toda ella responde al
 * toque (el tercio izquierdo vuelve, el resto avanza).
 */
export function StoryStage({
  media,
  upcoming,
  label,
  playing,
  header,
  children,
  onPrevious,
  onNext,
  onHold,
  onClose,
  onCompleted,
}: {
  media: Media;
  /** La siguiente: se va bajando mientras se mira esta, para que no aparezca en negro. */
  upcoming?: Media;
  label: string;
  /** En pausa, el vídeo también se para. */
  playing: boolean;
  header: ReactNode;
  /** Stickers y respuesta, al pie y sobre la imagen. */
  children: ReactNode;
  /** Sin nada antes, el toque de la izquierda queda apagado. */
  onPrevious?: () => void;
  onNext: () => void;
  /** Mantener pulsado para mirar con calma, y soltar. */
  onHold: (held: boolean) => void;
  onClose: () => void;
  /** Un vídeo ha llegado al final. */
  onCompleted?: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const close = useRef(onClose);
  close.current = onClose;
  // Arrastrar hacia abajo cierra las historias; un toque pasa a la anterior o a la siguiente.
  const drag = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy > DRAG_START && g.dy > Math.abs(g.dx),
      onPanResponderRelease: (_, g) => {
        if (g.dy > CLOSE_DRAG) close.current();
      },
    }),
  ).current;
  const hold = { onLongPress: () => onHold(true), onPressOut: () => onHold(false) };
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
      <MediaView
        key={media.id}
        media={media}
        active={playing}
        muted={false}
        fit="cover"
        onCompleted={onCompleted}
        label={label}
        style={{ position: 'absolute', width: '100%', height: '100%' }}
      />
      {upcoming ? (
        <MediaImage
          id={upcoming.id}
          poster={upcoming.kind === 'video' ? 'completa' : false}
          style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
        />
      ) : null}
      <View
        {...drag.panHandlers}
        style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, flexDirection: 'row' }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('social.previousStory')}
          accessibilityState={{ disabled: !onPrevious }}
          onPress={onPrevious}
          {...hold}
          style={{ flex: 1 }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('social.nextStory')}
          onPress={onNext}
          {...hold}
          style={{ flex: 2 }}
        />
      </View>
      <Fade edge="top" height={insets.top + HEADER_MIN_HEIGHT * 2} />
      <Fade edge="bottom" height={FOOT_FADE} />
      <KeyboardAvoidingView
        pointerEvents="box-none"
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1, justifyContent: 'space-between' }}
      >
        <View style={{ paddingTop: insets.top + space[2], paddingHorizontal: space[4] }}>
          {header}
        </View>
        <View
          pointerEvents="box-none"
          style={{
            gap: space[3],
            paddingHorizontal: space[4],
            paddingBottom: insets.bottom + space[3],
          }}
        >
          {children}
        </View>
      </KeyboardAvoidingView>
    </View>
  );
}
