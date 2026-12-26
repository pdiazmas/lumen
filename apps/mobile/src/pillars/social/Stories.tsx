import type { Story } from '@lumen/contracts';
import {
  EmptyState,
  IconButton,
  ListItem,
  Sheet,
  Text,
  TextField,
  onMedia,
  space,
  useTheme,
} from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Animated, Easing, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { sendErrorKey } from '@/messaging/sendFailure';
import { useMessaging } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useTimeAgo } from '@/shell/useFormatDate';
import { PersonAvatar } from './PersonAvatar';
import { storiesApi } from './api';
import { leave } from './navigation';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { PillComposer } from './PillComposer';
import { nameOf } from './profileName';
import { StickerView } from './Stickers';
import { StoryInsightsSheet } from './StoryInsightsSheet';
import { StoryStage } from './StoryStage';

type Params = { autor?: string; destacada?: string; historia?: string };

const noTray = async () => null;

/** Qué historias enseñar: las activas de una cuenta, una destacada o una sola. */
async function loadStories({ autor, destacada, historia }: Params): Promise<Story[]> {
  if (autor) return (await storiesApi.ofAuthor(autor)).stories;
  if (destacada) return (await storiesApi.highlight(destacada)).stories;
  return historia ? [await storiesApi.get(historia)] : [];
}

/** Lo que dura una foto antes de pasar sola a la siguiente; un vídeo dura lo que dure. */
const STORY_MS = 5000;

/** Barras de arriba: una por historia; la actual se va llenando si avanza sola. */
function Progress({ index, total, running }: { index: number; total: number; running: boolean }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const fill = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    fill.setValue(running ? 0 : 1);
    if (!running) return;
    const timing = Animated.timing(fill, {
      toValue: 1,
      duration: STORY_MS,
      easing: Easing.linear,
      useNativeDriver: false,
    });
    timing.start();
    return () => timing.stop();
  }, [fill, index, running]);
  return (
    <View
      accessible
      accessibilityLabel={t('social.storyStep', { index: index + 1, total })}
      style={{ flexDirection: 'row', gap: 4 }}
    >
      {Array.from({ length: total }, (_, i) => (
        <View
          key={i}
          style={{
            flex: 1,
            height: 3,
            borderRadius: 2,
            overflow: 'hidden',
            backgroundColor: i < index ? colors.ink : colors.borderStrong,
          }}
        >
          {i === index ? (
            <Animated.View
              style={{
                height: '100%',
                backgroundColor: colors.ink,
                width: fill.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
              }}
            />
          ) : null}
        </View>
      ))}
    </View>
  );
}

function OwnMenu({
  story,
  highlightId,
  onClose,
  onInsights,
  onRemove,
}: {
  story: Story;
  highlightId?: string;
  onClose: () => void;
  onInsights: () => void;
  onRemove: () => void;
}) {
  const { t } = useTranslation();
  const go = (params: { id?: string; historia?: string }) => {
    onClose();
    router.push({ pathname: '/social/destacada', params });
  };
  return (
    <Sheet visible title={t('social.more')} onClose={onClose}>
      <View>
        <ListItem icon="ver" title={t('social.storyActivity')} onPress={onInsights} />
        {highlightId ? (
          <ListItem
            icon="editar"
            title={t('social.editHighlight')}
            onPress={() => go({ id: highlightId })}
          />
        ) : (
          <ListItem
            icon="anadir"
            title={t('social.addToHighlight')}
            onPress={() => go({ historia: story.id })}
          />
        )}
        <ListItem icon="papelera" title={t('social.deleteStory')} last onPress={onRemove} />
      </View>
    </Sheet>
  );
}

/** Responder por el chat cifrado: el servidor de Social no ve el texto (SEC-18). */
function ReplyBox({ story, onTyping }: { story: Story; onTyping: (typing: boolean) => void }) {
  const { t } = useTranslation();
  const runtime = useMessaging((s) => s.runtime);
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const [failed, setFailed] = useState<ReturnType<typeof sendErrorKey> | null>(null);
  const name = nameOf(story.author);
  const { skin } = useTheme();
  const send = useAction(async () => {
    if (!runtime) return;
    setFailed(null);
    try {
      await runtime.sendText(
        story.author.accountId,
        'social',
        t('social.storyReplyMessage', { text: text.trim() }),
      );
    } catch (error) {
      setFailed(sendErrorKey(error));
      return;
    }
    setText('');
    setSent(true);
    onTyping(false);
  });
  if (!runtime) return <Text tone="inkMuted">{t('social.chatUnavailable')}</Text>;
  const change = (value: string) => {
    setText(value);
    setSent(false);
    onTyping(value.length > 0);
  };
  const submit = text.trim() && !send.busy ? () => void send.run() : undefined;
  if (skin) {
    return (
      <PillComposer
        media
        label={t('social.replyTo', { name })}
        value={text}
        onChangeText={change}
        action={t('social.send')}
        onSubmit={submit}
        note={failed ? t(failed, { name }) : sent ? t('social.replySent') : undefined}
        failed={Boolean(failed)}
      />
    );
  }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[2] }}>
      <View style={{ flex: 1 }}>
        <TextField
          label={t('social.replyTo', { name })}
          value={text}
          onChangeText={change}
          help={sent ? t('social.replySent') : undefined}
          error={failed ? t(failed, { name }) : undefined}
        />
      </View>
      <IconButton icon="enviar" label={t('social.send')} onPress={submit} />
    </View>
  );
}

/** Ver historias (m-soc-historia-ver, SOC-08): las fotos pasan solas y se avanza tocando. */
export default function Stories() {
  const { t } = useTranslation();
  const timeAgo = useTimeAgo();
  const { autor, destacada, historia } = useLocalSearchParams<Params>();
  const load = useCallback(
    () => loadStories({ autor, destacada, historia }),
    [autor, destacada, historia],
  );
  const { data, failed } = useResource(load);
  const [stories, setStories] = useState<Story[]>([]);
  const [index, setIndex] = useState(0);
  const [sheet, setSheet] = useState<'menu' | 'insights' | 'delete' | null>(null);
  useEffect(() => {
    if (!data) return;
    setStories(data);
    const unseen = data.findIndex((s) => !s.seen);
    setIndex(autor && unseen > 0 ? unseen : 0);
  }, [data, autor]);
  const story = stories[index];
  useEffect(() => {
    if (story && !story.seen) void storiesApi.view(story.id).catch(() => undefined);
  }, [story]);
  // Vistas las de una cuenta, sigue con la siguiente de la fila; tras la última, se sale.
  const tray = useResource(autor ? storiesApi.tray : noTray);
  const nextAuthor = () => {
    const rings = tray.data?.rings ?? [];
    const at = rings.findIndex((r) => r.author.accountId === autor);
    return at < 0 ? undefined : rings[at + 1]?.author.accountId;
  };
  const go = (step: number) => {
    const next = index + step;
    if (next < 0) return;
    if (next < stories.length) return setIndex(next);
    const author = nextAuthor();
    if (author) router.setParams({ autor: author });
    else leave();
  };
  // Las fotos pasan solas; se para con el botón, al escribir una respuesta o con una hoja abierta.
  const { reduceMotion, skin } = useTheme();
  const [paused, setPaused] = useState(false);
  const [typing, setTyping] = useState(false);
  const video = story?.media.kind === 'video';
  const running = Boolean(story) && !paused && !typing && !sheet && !reduceMotion;
  const advance = useRef(go);
  advance.current = go;
  useEffect(() => {
    if (!running || video) return;
    const timer = setTimeout(() => advance.current(1), STORY_MS);
    return () => clearTimeout(timer);
  }, [running, video, story?.id]);
  const replace = (updated: Story) =>
    setStories((list) => list.map((s) => (s.id === updated.id ? updated : s)));
  if (!story) {
    return (
      <Screen header={<ScreenHeader title={t('social.stories')} leading={<BackButton />} />}>
        {failed || data ? <EmptyState icon="ocultar" title={t('social.storyUnavailable')} /> : null}
      </Screen>
    );
  }
  const name = nameOf(story.author);
  const subtitle = [
    timeAgo(story.createdAt),
    story.audience === 'mejores-amigos' ? t('social.bestFriends') : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <StoryStage
      media={story.media}
      label={t('social.storyOf', { name })}
      onPrevious={() => go(-1)}
      onNext={() => go(1)}
      onClose={leave}
      onCompleted={running ? () => go(1) : undefined}
      header={
        <View style={{ gap: space[2] }}>
          <Progress index={index} total={stories.length} running={running && !video} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
            <PersonAvatar person={story.author} />
            <View style={{ flex: 1 }}>
              <Text
                variant="label"
                accessibilityRole="header"
                accessibilityLabel={t('social.storyOf', { name })}
                style={onMedia}
              >
                {skin ? name : t('social.storyOf', { name })}
              </Text>
              <Text variant="bodySm" style={onMedia}>
                {subtitle}
              </Text>
            </View>
            {story.own ? (
              <IconButton icon="mas" label={t('social.more')} onPress={() => setSheet('menu')} />
            ) : null}
            {reduceMotion ? null : (
              <IconButton
                icon={paused ? 'reproducir' : 'pausa'}
                label={t(paused ? 'social.resumeStory' : 'social.pauseStory')}
                onPress={() => setPaused((value) => !value)}
              />
            )}
            <IconButton icon="cerrar" label={t('social.close')} onPress={() => leave()} />
          </View>
        </View>
      }
    >
      {story.stickers.map((sticker, i) => (
        <StickerView key={`${story.id}-${i}`} story={story} sticker={sticker} onChange={replace} />
      ))}
      {story.own ? null : <ReplyBox story={story} onTyping={setTyping} />}
      {sheet === 'menu' ? (
        <OwnMenu
          story={story}
          highlightId={destacada}
          onClose={() => setSheet(null)}
          onInsights={() => setSheet('insights')}
          onRemove={() => setSheet('delete')}
        />
      ) : null}
      {sheet === 'insights' ? (
        <StoryInsightsSheet story={story} onClose={() => setSheet(null)} />
      ) : null}
      {sheet === 'delete' ? (
        <ConfirmSheet
          title={t('social.deleteStory')}
          text={t('social.deleteStoryText')}
          danger
          onClose={() => setSheet(null)}
          onConfirm={async () => {
            await storiesApi.remove(story.id);
            setSheet(null);
            const rest = stories.filter((s) => s.id !== story.id);
            if (!rest.length) return leave();
            setStories(rest);
            setIndex(Math.min(index, rest.length - 1));
          }}
        />
      ) : null}
    </StoryStage>
  );
}
