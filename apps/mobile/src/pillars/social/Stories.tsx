import type { Story } from '@lumen/contracts';
import {
  EmptyState,
  IconButton,
  ListItem,
  Sheet,
  Text,
  TextField,
  space,
  useTheme,
} from '@lumen/ui';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { PanResponder, Pressable, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { useResource } from '@/api/useResource';
import { useMessaging } from '@/messaging/state';
import { Screen } from '@/shell/Screen';
import { useTimeAgo } from '@/shell/useFormatDate';
import { PersonAvatar } from './PersonAvatar';
import { storiesApi } from './api';
import { leave } from './navigation';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { MediaView } from './MediaView';
import { nameOf } from './profileName';
import { StickerView } from './Stickers';
import { StoryInsightsSheet } from './StoryInsightsSheet';

type Params = { autor?: string; destacada?: string; historia?: string };

/** Arrastre hacia abajo que cierra las historias. */
const CLOSE_DRAG = 90;
const noTray = async () => null;

/** Alto máximo de la historia, para que quepan la cabecera y la respuesta. */
const STORY_MAX_HEIGHT = 520;

/** Qué historias enseñar: las activas de una cuenta, una destacada o una sola. */
async function loadStories({ autor, destacada, historia }: Params): Promise<Story[]> {
  if (autor) return (await storiesApi.ofAuthor(autor)).stories;
  if (destacada) return (await storiesApi.highlight(destacada)).stories;
  return historia ? [await storiesApi.get(historia)] : [];
}

function Progress({ index, total }: { index: number; total: number }) {
  const { t } = useTranslation();
  const { colors } = useTheme();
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
            backgroundColor: i <= index ? colors.ink : colors.borderStrong,
          }}
        />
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
function ReplyBox({ story }: { story: Story }) {
  const { t } = useTranslation();
  const runtime = useMessaging((s) => s.runtime);
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const name = nameOf(story.author);
  const send = useAction(async () => {
    if (!runtime) return;
    await runtime.sendText(
      story.author.accountId,
      'social',
      t('social.storyReplyMessage', { text: text.trim() }),
    );
    setText('');
    setSent(true);
  });
  if (!runtime) return <Text tone="inkMuted">{t('social.chatUnavailable')}</Text>;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space[2] }}>
      <View style={{ flex: 1 }}>
        <TextField
          label={t('social.replyTo', { name })}
          value={text}
          onChangeText={(value) => {
            setText(value);
            setSent(false);
          }}
          help={sent ? t('social.replySent') : undefined}
        />
      </View>
      <IconButton
        icon="enviar"
        label={t('social.send')}
        onPress={text.trim() && !send.busy ? () => void send.run() : undefined}
      />
    </View>
  );
}

/** Ver historias (m-soc-historia-ver, SOC-08): se avanza tocando, sin temporizador. */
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
  // Arrastrar la historia hacia abajo la cierra.
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponderCapture: (_event, { dx, dy }) =>
          dy > 16 && dy > 2 * Math.abs(dx),
        onPanResponderRelease: (_event, { dy, vy }) => {
          if (dy > CLOSE_DRAG || vy > 0.9) leave();
        },
      }),
    [],
  );
  const replace = (updated: Story) =>
    setStories((list) => list.map((s) => (s.id === updated.id ? updated : s)));
  if (!story) {
    return (
      <Screen>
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
    <Screen
      header={
        <View style={{ gap: space[2], padding: space[4] }}>
          <Progress index={index} total={stories.length} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
            <PersonAvatar person={story.author} />
            <View style={{ flex: 1 }}>
              <Text variant="label" accessibilityRole="header">
                {t('social.storyOf', { name })}
              </Text>
              <Text variant="bodySm" tone="inkMuted">
                {subtitle}
              </Text>
            </View>
            {story.own ? (
              <IconButton icon="mas" label={t('social.more')} onPress={() => setSheet('menu')} />
            ) : null}
            <IconButton icon="cerrar" label={t('social.close')} onPress={() => leave()} />
          </View>
        </View>
      }
      footer={story.own ? null : <ReplyBox story={story} />}
    >
      <View
        {...pan.panHandlers}
        style={{
          // Centrada: con el alto limitado no llena el ancho de la pantalla.
          alignSelf: 'center',
          width: '100%',
          maxWidth: (STORY_MAX_HEIGHT * 9) / 16,
          aspectRatio: 9 / 16,
          borderRadius: 16,
          overflow: 'hidden',
        }}
      >
        <MediaView
          key={story.id}
          media={story.media}
          muted={false}
          label={t('social.storyOf', { name })}
          style={{ width: '100%', height: '100%' }}
        />
        <View style={{ position: 'absolute', inset: 0, flexDirection: 'row' }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('social.previousStory')}
            onPress={() => go(-1)}
            style={{ flex: 1 }}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('social.nextStory')}
            onPress={() => go(1)}
            style={{ flex: 2 }}
          />
        </View>
      </View>
      {story.stickers.map((sticker, i) => (
        <StickerView key={`${story.id}-${i}`} story={story} sticker={sticker} onChange={replace} />
      ))}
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
    </Screen>
  );
}
