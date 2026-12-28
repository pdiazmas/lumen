import { MUSIC_TEXT_MAX, OVERLAY_MAX, SUBTITLE_TEXT_MAX, type SubtitleCue } from '@lumen/contracts';
import { Button, Chip, EmptyState, IconButton, Text, TextField, onMedia, space } from '@lumen/ui';
import { useVideoPlayer, VideoView } from 'expo-video';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { lengthOf, setVideoEdit, trimEnd, trimStart, usePostDraft, type VideoEdit } from './draft';
import { FilterChips, FilterPreview } from './FilterChips';
import { generateSubtitles } from './subtitles';

type Tool = 'recortar' | 'texto' | 'musica' | 'filtros' | 'subtitulos';

const TOOLS: { key: Tool; label: string }[] = [
  { key: 'recortar', label: 'social.toolTrim' },
  { key: 'texto', label: 'social.toolText' },
  { key: 'musica', label: 'social.toolMusic' },
  { key: 'filtros', label: 'social.toolFilters' },
  { key: 'subtitulos', label: 'social.toolSubtitles' },
];

export const clock = (seconds: number) => {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
};

/** Un extremo del recorte con botones de un segundo (accesibles, sin arrastrar). */
function TrimRow({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
}) {
  const { t } = useTranslation();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
      <Text style={{ flex: 1 }}>{`${label} · ${clock(value)}`}</Text>
      <Button
        label={t('social.secondLess')}
        variant="secondary"
        small
        onPress={() => onChange(value - 1)}
      />
      <Button
        label={t('social.secondMore')}
        variant="secondary"
        small
        onPress={() => onChange(value + 1)}
      />
    </View>
  );
}

function TrimPanel({ edit, duration }: { edit: VideoEdit; duration: number }) {
  const { t } = useTranslation();
  return (
    <View style={{ gap: space[2] }}>
      <TrimRow
        label={t('social.trimStart')}
        value={edit.start}
        onChange={(value) => setVideoEdit(trimStart(edit, duration, value))}
      />
      <TrimRow
        label={t('social.trimEnd')}
        value={edit.end}
        onChange={(value) => setVideoEdit(trimEnd(edit, duration, value))}
      />
    </View>
  );
}

function SubtitlesPanel({ uri, edit }: { uri: string; edit: VideoEdit }) {
  const { t, i18n } = useTranslation();
  const [unavailable, setUnavailable] = useState(false);
  const generate = useAction(async () => {
    const cues = await generateSubtitles(uri, i18n.language);
    setUnavailable(cues === null);
    if (cues) setVideoEdit({ subtitles: cues });
  });
  const update = (i: number, change: Partial<SubtitleCue>) =>
    setVideoEdit({ subtitles: edit.subtitles.map((c, j) => (j === i ? { ...c, ...change } : c)) });
  return (
    <View style={{ gap: space[2] }}>
      <Text variant="bodySm" tone="inkMuted">
        {t('social.subtitlesHelp')}
      </Text>
      <Button
        label={t('social.generateSubtitles')}
        variant="secondary"
        loading={generate.busy}
        onPress={() => void generate.run()}
      />
      {unavailable ? <Text tone="inkMuted">{t('social.subtitlesUnavailable')}</Text> : null}
      {edit.subtitles.map((cue, i) => (
        <View
          key={`${cue.startMs}-${i}`}
          style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[2] }}
        >
          <View style={{ flex: 1 }}>
            <TextField
              label={clock(cue.startMs / 1000)}
              value={cue.text}
              onChangeText={(text) => update(i, { text })}
              maxLength={SUBTITLE_TEXT_MAX}
            />
          </View>
          <IconButton
            icon="papelera"
            label={t('social.removeSubtitle')}
            onPress={() => setVideoEdit({ subtitles: edit.subtitles.filter((_, j) => j !== i) })}
          />
        </View>
      ))}
    </View>
  );
}

/** Editor de vídeo básico (m-soc-editor-video, SOC-06): recorte, texto, música, filtros y subtítulos. */
export default function VideoEditor() {
  const { t } = useTranslation();
  const video = usePostDraft((s) => s.video);
  const edit = usePostDraft((s) => s.edit);
  const [tool, setTool] = useState<Tool>('recortar');
  const player = useVideoPlayer(video?.uri ?? null, (p) => {
    p.loop = true;
    p.timeUpdateEventInterval = 0.25;
  });
  // La vista previa enseña solo el trozo elegido: al pasar del fin, vuelve al inicio.
  const start = edit?.start ?? 0;
  const end = edit?.end ?? 0;
  useEffect(() => {
    player.currentTime = start;
    const subscription = player.addListener('timeUpdate', ({ currentTime }) => {
      if (end && (currentTime >= end || currentTime < start - 1)) player.currentTime = start;
    });
    return () => subscription.remove();
  }, [player, start, end]);
  const header = <ScreenHeader title={t('social.videoEditor')} leading={<BackButton />} />;
  if (!video || !edit) {
    return (
      <Screen header={header}>
        <EmptyState
          icon="video"
          title={t('social.noVideo')}
          action={
            <Button
              label={t('social.camera')}
              icon="camara"
              variant="secondary"
              onPress={() =>
                router.replace({ pathname: '/social/camara', params: { modo: 'reel' } })
              }
            />
          }
        />
      </Screen>
    );
  }
  const duration = lengthOf(video);
  return (
    <Screen
      header={header}
      footer={
        <Button
          label={t('social.next')}
          block
          onPress={() => {
            player.pause();
            router.push('/social/publicar');
          }}
        />
      }
    >
      <View style={{ aspectRatio: 9 / 16, maxHeight: 420, borderRadius: 16, overflow: 'hidden' }}>
        <VideoView player={player} contentFit="cover" style={{ flex: 1 }} />
        <FilterPreview filter={edit.filter} />
        {edit.overlay ? (
          <Text
            variant="titleMd"
            align="center"
            style={{
              position: 'absolute',
              top: space[6],
              left: space[4],
              right: space[4],
              ...onMedia,
            }}
          >
            {edit.overlay}
          </Text>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
        <Text tone="inkMuted" style={{ flex: 1 }}>
          {t('social.previewLength', { time: clock(edit.end - edit.start) })}
        </Text>
        <IconButton icon="reproducir" label={t('social.play')} onPress={() => player.play()} />
        <IconButton icon="pausa" label={t('social.pause')} onPress={() => player.pause()} />
      </View>
      <ScrollView
        horizontal
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: space[2] }}
      >
        {TOOLS.map((item) => (
          <Chip
            key={item.key}
            label={t(item.label)}
            selected={tool === item.key}
            onPress={() => setTool(item.key)}
          />
        ))}
      </ScrollView>
      {tool === 'recortar' ? <TrimPanel edit={edit} duration={duration} /> : null}
      {tool === 'texto' ? (
        <TextField
          label={t('social.overlayText')}
          value={edit.overlay}
          onChangeText={(overlay) => setVideoEdit({ overlay })}
          maxLength={OVERLAY_MAX}
        />
      ) : null}
      {tool === 'musica' ? (
        <View style={{ gap: space[2] }}>
          <Text variant="bodySm" tone="inkMuted">
            {t('social.musicHelp')}
          </Text>
          <TextField
            label={t('social.songTitle')}
            value={edit.music?.title ?? ''}
            onChangeText={(title) =>
              setVideoEdit({ music: { title, artist: edit.music?.artist ?? '' } })
            }
            maxLength={MUSIC_TEXT_MAX}
          />
          <TextField
            label={t('social.songArtist')}
            value={edit.music?.artist ?? ''}
            onChangeText={(artist) =>
              setVideoEdit({ music: { title: edit.music?.title ?? '', artist } })
            }
            maxLength={MUSIC_TEXT_MAX}
          />
        </View>
      ) : null}
      {tool === 'filtros' ? (
        <FilterChips value={edit.filter} onChange={(filter) => setVideoEdit({ filter })} />
      ) : null}
      {tool === 'subtitulos' ? <SubtitlesPanel uri={video.uri} edit={edit} /> : null}
    </Screen>
  );
}
