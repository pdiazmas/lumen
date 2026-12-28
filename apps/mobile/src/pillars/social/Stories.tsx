import type { Story } from '@lumen/contracts';
import {
  EmptyState,
  IconButton,
  ListItem,
  Sheet,
  Text,
  onMedia,
  size,
  space,
  useTheme,
  SheetGroup,
} from '@lumen/ui';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Animated, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { unlessGone } from '@/api/unlessGone';
import { useFocusedResource } from '@/api/useFocusedResource';
import { useResource } from '@/api/useResource';
import { sendErrorKey } from '@/messaging/sendFailure';
import { useMessaging } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { useAppOpen } from '@/shell/useAppOpen';
import { useTimeAgo } from '@/shell/useFormatDate';
import { useScreenReader } from '@/shell/useScreenReader';
import { storiesApi } from './api';
import { leave, openProfile } from './navigation';
import { PersonAvatar } from './PersonAvatar';
import { PillComposer, rest } from './PillComposer';
import { nameOf } from './profileName';
import { ReportSheet } from './ReportSheet';
import { StickerView } from './Stickers';
import { StoryInsightsSheet } from './StoryInsightsSheet';
import { StoryStage } from './StoryStage';
import { useStoryClock } from './useStoryClock';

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

/** Parte de la pantalla que pueden ocupar los stickers antes de desplazarse por dentro. */
const STICKERS_SHARE = 0.45;

/** Barras de arriba: una por historia; la actual se va llenando si avanza sola. */
function Progress({
  index,
  total,
  fill,
}: {
  index: number;
  total: number;
  /** Lo que lleva la actual; sin él (no avanza sola), se ve llena. */
  fill?: Animated.Value;
}) {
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
            overflow: 'hidden',
            backgroundColor: i < index ? colors.ink : colors.borderStrong,
          }}
        >
          {i === index ? (
            <Animated.View
              style={{
                height: '100%',
                backgroundColor: colors.ink,
                transformOrigin: 'left',
                transform: [{ scaleX: fill ?? 1 }],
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
  const [choosing, setChoosing] = useState(false);
  const { accountId } = story.author;
  const load = useCallback(() => storiesApi.highlights(accountId), [accountId]);
  const { data } = useResource(load);
  const existing = data?.highlights ?? [];
  const go = (params: { id?: string; historia?: string }) => {
    onClose();
    router.push({ pathname: '/social/destacada', params });
  };
  if (choosing) {
    return (
      <Sheet visible title={t('social.addToHighlight')} onClose={onClose}>
        <View>
          {existing.map((h) => (
            <ListItem
              key={h.id}
              icon="galeria"
              title={h.title}
              onPress={() => go({ id: h.id, historia: story.id })}
            />
          ))}
          <ListItem
            icon="anadir"
            title={t('social.newHighlightTitle')}
            last
            onPress={() => go({ historia: story.id })}
          />
        </View>
      </Sheet>
    );
  }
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
            onPress={() => (existing.length ? setChoosing(true) : go({ historia: story.id }))}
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
  const send = useAction(async () => {
    if (!runtime) return;
    const reply = text.trim();
    setFailed(null);
    try {
      await runtime.sendText(
        story.author.accountId,
        'social',
        t('social.storyReplyMessage', { text: reply }),
      );
    } catch (error) {
      setFailed(sendErrorKey(error));
      return;
    }
    setText((now) => rest(now, reply));
    setSent(true);
    onTyping(false);
  });
  if (!runtime) return <Text style={onMedia}>{t('social.chatUnavailable')}</Text>;
  return (
    <PillComposer
      media
      label={t('social.replyTo', { name })}
      value={text}
      onChangeText={(value) => {
        setText(value);
        setSent(false);
        onTyping(true);
      }}
      onFocus={() => onTyping(true)}
      onBlur={() => onTyping(text.length > 0)}
      action={t('social.send')}
      onSubmit={text.trim() && !send.busy ? () => void send.run() : undefined}
      note={failed ? t(failed, { name }) : sent ? t('social.replySent') : undefined}
      failed={Boolean(failed)}
    />
  );
}

type OpenSheet = 'menu' | 'insights' | 'delete' | 'report' | null;

/** Las historias de una cuenta o de una destacada, una tras otra. */
function Viewer({
  params,
  onPreviousAuthor,
  onNextAuthor,
}: {
  params: Params;
  /** Quien va antes en la fila; sin nadie, la primera historia no retrocede. */
  onPreviousAuthor?: () => void;
  /** Vistas las de una cuenta, sigue con la siguiente de la fila; tras la última, se sale. */
  onNextAuthor: () => void;
}) {
  const { t } = useTranslation();
  const { reduceMotion } = useTheme();
  const { height } = useWindowDimensions();
  const timeAgo = useTimeAgo();
  const focused = useIsFocused();
  const open = useAppOpen();
  const reader = useScreenReader();
  const { autor, destacada, historia } = params;
  const load = useCallback(
    () => loadStories({ autor, destacada, historia }),
    [autor, destacada, historia],
  );
  // Al volver de editar una destacada o de borrar una historia, lo que se ve es lo que queda.
  const { data, failed, missing, reload } = useFocusedResource(load);
  const [stories, setStories] = useState<Story[]>([]);
  const [index, setIndex] = useState(0);
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
  const [typing, setTyping] = useState(false);
  const story = stories[index];
  const storyId = story?.id;
  const current = useRef(storyId);
  current.current = storyId;
  useEffect(() => {
    if (!data) return;
    setStories(data);
    // Puestas al día, se sigue por la que se estaba viendo; al abrir, por la primera sin ver.
    const at = data.findIndex((s) => s.id === current.current);
    const unseen = autor ? data.findIndex((s) => !s.seen) : 0;
    setIndex(Math.max(0, at < 0 ? unseen : at));
  }, [data, autor]);
  const seen = story?.seen;
  useEffect(() => {
    if (storyId && !seen) void storiesApi.view(storyId).catch(() => undefined);
  }, [storyId, seen]);
  useEffect(() => setTyping(false), [storyId]);
  const next = () => (index + 1 < stories.length ? setIndex(index + 1) : onNextAuthor());
  const previous = index > 0 ? () => setIndex(index - 1) : onPreviousAuthor;

  // Pasan solas; se paran con el botón, al mantener pulsado, al escribir, con una hoja abierta o al
  // salir de la pantalla o de la app. Con «Reducir movimiento» o lector de pantalla se avanza siempre a mano.
  const byHand = reduceMotion || reader;
  const playing = Boolean(story) && focused && open && !paused && !held && !typing && !sheet;
  const video = story?.media.kind === 'video';
  const fill = useStoryClock(
    storyId,
    playing && !byHand,
    (video && story?.media.durationMs) || STORY_MS,
    // Un vídeo avisa él mismo al acabar: puede ir por detrás del reloj si la conexión es lenta.
    () => (video ? undefined : next()),
  );
  const replace = (updated: Story) =>
    setStories((list) => list.map((s) => (s.id === updated.id ? updated : s)));
  if (!story) {
    return (
      <Screen
        failed={failed && !missing}
        onRefresh={reload}
        header={<ScreenHeader title={t('social.stories')} leading={<BackButton />} />}
      >
        {missing || (data && !data.length) ? (
          <EmptyState icon="ocultar" title={t('social.storyUnavailable')} />
        ) : null}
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
  const close = () => setSheet(null);
  return (
    <StoryStage
      media={story.media}
      upcoming={stories[index + 1]?.media}
      label={t('social.storyOf', { name })}
      playing={playing}
      onPrevious={previous}
      onNext={next}
      onHold={setHeld}
      onClose={leave}
      onCompleted={byHand ? undefined : next}
      header={
        <View style={{ gap: space[2] }}>
          <Progress index={index} total={stories.length} fill={byHand ? undefined : fill} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space[2] }}>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={t('social.openProfile', { name })}
              onPress={() => openProfile(story.author.username)}
              hitSlop={(size.touch - size.avatarSm) / 2}
            >
              <PersonAvatar person={story.author} />
            </Pressable>
            <View style={{ flex: 1 }}>
              <Text
                variant="label"
                accessibilityRole="header"
                accessibilityLabel={t('social.storyOf', { name })}
                numberOfLines={1}
                style={onMedia}
              >
                {name}
              </Text>
              <Text variant="bodySm" numberOfLines={1} style={onMedia}>
                {subtitle}
              </Text>
            </View>
            <IconButton icon="mas" label={t('social.more')} onPress={() => setSheet('menu')} />
            {byHand && !video ? null : (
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
      {story.stickers.length ? (
        <ScrollView
          keyboardShouldPersistTaps="handled"
          style={{ flexGrow: 0, maxHeight: height * STICKERS_SHARE }}
          contentContainerStyle={{ gap: space[3] }}
        >
          {story.stickers.map((sticker, i) => (
            <StickerView
              key={`${story.id}-${i}`}
              story={story}
              sticker={sticker}
              onChange={replace}
              onTyping={setTyping}
            />
          ))}
        </ScrollView>
      ) : null}
      {story.own ? null : <ReplyBox key={story.id} story={story} onTyping={setTyping} />}
      <SheetGroup>
        {sheet === 'menu' && story.own ? (
          <OwnMenu
            story={story}
            highlightId={destacada}
            onClose={close}
            onInsights={() => setSheet('insights')}
            onRemove={() => setSheet('delete')}
          />
        ) : null}
        {sheet === 'menu' && !story.own ? (
          <Sheet visible title={t('social.more')} onClose={close}>
            <ListItem
              icon="escudo-alerta"
              title={t('social.report.historia')}
              last
              onPress={() => setSheet('report')}
            />
          </Sheet>
        ) : null}
        {sheet === 'report' ? (
          <ReportSheet target={{ kind: 'historia', targetId: story.id }} onClose={close} />
        ) : null}
        {sheet === 'insights' ? <StoryInsightsSheet story={story} onClose={close} /> : null}
        {sheet === 'delete' ? (
          <ConfirmSheet
            title={t('social.deleteStory')}
            text={t('social.deleteStoryText')}
            danger
            onClose={close}
            onConfirm={async () => {
              await unlessGone(storiesApi.remove(story.id));
              close();
              const left = stories.filter((s) => s.id !== story.id);
              if (!left.length) return leave();
              setStories(left);
              setIndex(Math.min(index, left.length - 1));
            }}
          />
        ) : null}
      </SheetGroup>
    </StoryStage>
  );
}

/** Ver historias (m-soc-historia-ver, SOC-08): las fotos pasan solas y se avanza tocando. */
export default function Stories() {
  const params = useLocalSearchParams<Params>();
  const { autor, destacada, historia } = params;
  // La fila se pide una vez, al abrir: verla cambia su orden y no hay que perder el sitio.
  const [fromTray] = useState(Boolean(autor));
  const { data: tray } = useResource(fromTray ? storiesApi.tray : noTray);
  const rings = tray?.rings ?? [];
  const at = rings.findIndex((r) => r.author.accountId === autor);
  const author = (step: number) => (at < 0 ? undefined : rings[at + step]?.author.accountId);
  const [before, after] = [author(-1), author(1)];
  return (
    <Viewer
      key={autor ?? destacada ?? historia}
      params={params}
      onPreviousAuthor={before ? () => router.setParams({ autor: before }) : undefined}
      onNextAuthor={() => (after ? router.setParams({ autor: after }) : leave())}
    />
  );
}
