import type { Media } from '@lumen/contracts';
import { space, useTheme } from '@lumen/ui';
import { useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyboardAvoidingView, PanResponder, Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DarkTheme } from '@/shell/DarkTheme';
import { HEADER_MIN_HEIGHT } from '@/shell/Screen';
import { Fade } from './ImmersiveFeed';
import { MediaView } from './MediaView';

/** Cuánto hay que arrastrar hacia abajo para cerrar, y desde cuánto cuenta como arrastre. */
const CLOSE_DRAG = 80;
const DRAG_START = 12;
/** Alto del oscurecido de abajo, bajo los stickers y la respuesta. */
const FOOT_FADE = 260;

function Stage({
  media,
  label,
  header,
  children,
  onPrevious,
  onNext,
  onClose,
  onCompleted,
}: {
  media: Media;
  label: string;
  header: ReactNode;
  /** Stickers y respuesta, al pie y sobre la imagen. */
  children: ReactNode;
  onPrevious: () => void;
  onNext: () => void;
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
  return (
    <View style={{ flex: 1, backgroundColor: colors.surface0 }}>
      <MediaView
        key={media.id}
        media={media}
        muted={false}
        fit="cover"
        onCompleted={onCompleted}
        label={label}
        style={{ position: 'absolute', width: '100%', height: '100%' }}
      />
      <View
        {...drag.panHandlers}
        style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, flexDirection: 'row' }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('social.previousStory')}
          onPress={onPrevious}
          style={{ flex: 1 }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('social.nextStory')}
          onPress={onNext}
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

/**
 * Una historia a pantalla completa y siempre sobre oscuro: la foto o el vídeo llenan la pantalla,
 * y toda ella responde al toque (el tercio izquierdo vuelve, el resto avanza).
 */
export function StoryStage(props: Parameters<typeof Stage>[0]) {
  return (
    <DarkTheme>
      <Stage {...props} />
    </DarkTheme>
  );
}
