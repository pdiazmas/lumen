import type { Media } from '@lumen/contracts';
import { IconButton, Text, onMedia, space, useTheme } from '@lumen/ui';
import { useIsFocused } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useAppOpen } from '@/shell/useAppOpen';
import { usePreferences } from '@/state/preferences';
import { MediaImage } from './MediaImage';
import { useMediaSource } from './mediaUrl';

const caption = { ...onMedia, textAlign: 'center' as const };
const FULL = { position: 'absolute', width: '100%', height: '100%' } as const;

export interface VideoProps {
  /** Solo se reproduce el que está a la vista. */
  active?: boolean;
  muted?: boolean;
  /** Llenar su hueco, o verse entero si es apaisado. */
  fit?: 'cover' | 'contain';
  /** Lo que tapan la cabecera y el pie: el texto y los subtítulos van entre los dos. */
  inset?: { top: number; bottom: number };
  /** Se ha visto hasta el final (cuenta para las recomendaciones). */
  onCompleted?: () => void;
}

interface SocialVideoProps extends VideoProps {
  media: Media;
  label: string;
  style?: StyleProp<ViewStyle>;
}

/**
 * Con «Ahorro de datos» (NFR-18) se ve la portada y el vídeo no se descarga hasta pulsar
 * reproducir; después se comporta como siempre.
 */
export function SocialVideo(props: SocialVideoProps) {
  const { t } = useTranslation();
  const dataSaver = usePreferences((s) => s.dataSaver);
  const [requested, setRequested] = useState(false);
  if (!dataSaver || requested) return <VideoPlayer {...props} />;
  return (
    <View style={[props.style, { alignItems: 'center', justifyContent: 'center' }]}>
      <MediaImage
        id={props.media.id}
        poster="completa"
        label={props.label}
        fit={props.fit}
        style={FULL}
      />
      <IconButton
        icon="reproducir"
        filled
        label={t('social.play')}
        onPress={() => setRequested(true)}
      />
    </View>
  );
}

/** Margen para dar un vídeo por visto: el aviso de tiempo llega cada cuarto de segundo. */
const END_SLACK_MS = 400;

/** El vídeo con la sesión con la que se abrió: renovarla no lo corta; si falla, prueba la nueva. */
function usePlayer(id: string) {
  const latest = useMediaSource(id);
  const current = useRef(latest);
  current.current = latest;
  const [source, setSource] = useState(latest);
  const player = useVideoPlayer({ ...source, useCaching: true }, (p) => {
    p.loop = true;
    p.timeUpdateEventInterval = 0.25;
  });
  useEffect(() => {
    const subscription = player.addListener('statusChange', ({ status }) => {
      if (status === 'error') setSource(current.current);
    });
    return () => subscription.remove();
  }, [player]);
  return player;
}

/**
 * Vídeo de Social en bucle, con su texto encima y los subtítulos al pie (SOC-05, SOC-06). Se para
 * al salir de la pantalla. Con «Reducir movimiento» no empieza solo: se reproduce con los controles
 * del sistema (TRV-10).
 */
function VideoPlayer({
  media,
  active = true,
  muted = true,
  fit = 'cover',
  inset,
  label,
  onCompleted,
  style,
}: SocialVideoProps) {
  const { reduceMotion } = useTheme();
  const captions = usePreferences((s) => s.accessibility.captions);
  const focused = useIsFocused();
  // El sistema para el vídeo al salir de la app; al volver hay que seguirlo.
  const open = useAppOpen();
  const player = usePlayer(media.id);
  const [cue, setCue] = useState(() => cueAt(media, 0));
  // Hasta el primer fotograma se ve la portada, no un hueco negro.
  const [started, setStarted] = useState(false);
  useEffect(() => {
    player.muted = muted;
  }, [muted, player]);
  useEffect(() => {
    if (active && focused && open && !reduceMotion) player.play();
    else player.pause();
  }, [active, focused, open, reduceMotion, player]);
  const completed = useRef(onCompleted);
  completed.current = onCompleted;
  useEffect(() => {
    // Una vez por vuelta: cerca del final llegan varios avisos de tiempo seguidos.
    let told = false;
    const subscription = player.addListener('timeUpdate', ({ currentTime }) => {
      const now = currentTime * 1000;
      setCue(cueAt(media, now));
      const ended = Boolean(media.durationMs) && now >= media.durationMs! - END_SLACK_MS;
      if (ended && !told) completed.current?.();
      told = ended;
    });
    return () => subscription.remove();
  }, [player, media]);
  const between = { left: space[4], right: space[4], position: 'absolute' } as const;
  return (
    <View style={style}>
      {/* En iPhone un vídeo sin controles no existe para VoiceOver: lo anuncia lo que lo envuelve. */}
      <View
        accessible={!reduceMotion}
        accessibilityRole="image"
        accessibilityLabel={label}
        style={FULL}
      >
        <VideoView
          player={player}
          contentFit={fit}
          nativeControls={reduceMotion}
          onFirstFrameRender={() => setStarted(true)}
          style={FULL}
        />
      </View>
      {started ? null : (
        <View pointerEvents="none" style={FULL}>
          <MediaImage id={media.id} poster="completa" fit={fit} style={FULL} />
        </View>
      )}
      {media.overlay ? (
        <Text variant="titleMd" style={[caption, between, { top: (inset?.top ?? 0) + space[6] }]}>
          {media.overlay}
        </Text>
      ) : null}
      {captions && cue ? (
        <Text style={[caption, between, { bottom: (inset?.bottom ?? 0) + space[6] }]}>
          {cue.text}
        </Text>
      ) : null}
    </View>
  );
}

const cueAt = (media: Media, ms: number) =>
  media.subtitles.find((c) => ms >= c.startMs && ms < c.endMs);
