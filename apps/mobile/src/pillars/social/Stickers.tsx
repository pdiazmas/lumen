import {
  POLL_OPTIONS,
  STORY_ANSWER_MAX,
  StickerSchema,
  type Sticker,
  type Story,
} from '@lumen/contracts';
import {
  Button,
  Card,
  ListItem,
  Sheet,
  Text,
  TextField,
  radius,
  space,
  useTheme,
  type IconName,
} from '@lumen/ui';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { useState } from 'react';
import { ErrorText } from '@/shell/ErrorText';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { storiesApi } from './api';

export type StickerKind = Sticker['kind'];

export const STICKER_LABELS: Record<StickerKind, string> = {
  encuesta: 'social.stickerPoll',
  pregunta: 'social.stickerQuestion',
  enlace: 'social.stickerLink',
  lugar: 'social.stickerPlace',
  musica: 'social.stickerMusic',
  mencion: 'social.stickerMention',
};

/** Resumen de una línea de un sticker, para listas y lectores de pantalla. */
export function stickerSummary(sticker: Sticker): string {
  switch (sticker.kind) {
    case 'encuesta':
      return sticker.question;
    case 'pregunta':
      return sticker.prompt;
    case 'enlace':
      return sticker.url.replace(/^https:\/\//, '');
    case 'lugar':
      return sticker.name;
    case 'musica':
      return `${sticker.title} · ${sticker.artist}`;
    case 'mencion':
      return `@${sticker.username}`;
  }
}

const percent = (votes: number[], i: number) => {
  const total = votes.reduce((a, b) => a + b, 0);
  return total ? Math.round(((votes[i] ?? 0) * 100) / total) : 0;
};

function PollSticker({
  story,
  sticker,
  onChange,
}: {
  story: Story;
  sticker: Extract<Sticker, { kind: 'encuesta' }>;
  onChange: (story: Story) => void;
}) {
  const { t } = useTranslation();
  const vote = useAction(async (option: number) =>
    onChange(await storiesApi.vote(story.id, option)),
  );
  const votes = story.poll?.votes;
  return (
    <Card title={sticker.question}>
      <View style={{ gap: space[2] }}>
        {sticker.options.map((option, i) => (
          <Button
            key={option}
            label={votes ? t('social.pollResult', { option, percent: percent(votes, i) }) : option}
            variant="secondary"
            small
            block
            // La votada lleva su marca: el tono de «elegida» solo lo oía el lector de pantalla.
            icon={story.poll?.voted === i ? 'confirmar' : undefined}
            disabled={story.own || story.poll?.voted != null}
            accessibilityState={{ selected: story.poll?.voted === i }}
            onPress={() => void vote.run(i)}
          />
        ))}
        {vote.error ? <ErrorText>{vote.error}</ErrorText> : null}
      </View>
    </Card>
  );
}

function QuestionSticker({
  story,
  sticker,
  onTyping,
}: {
  story: Story;
  sticker: Extract<Sticker, { kind: 'pregunta' }>;
  onTyping: (typing: boolean) => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const send = useAction(async () => {
    await storiesApi.answer(story.id, text.trim());
    setText('');
    setSent(true);
    onTyping(false);
  });
  return (
    <Card title={sticker.prompt}>
      {story.own ? null : (
        <View style={{ gap: space[2] }}>
          <TextField
            label={t('social.answerPlaceholder')}
            value={text}
            onChangeText={(value) => {
              setText(value);
              setSent(false);
            }}
            onFocus={() => onTyping(true)}
            onBlur={() => onTyping(text.length > 0)}
            error={send.error ?? undefined}
            maxLength={STORY_ANSWER_MAX}
          />
          <Button
            label={t('social.send')}
            variant="secondary"
            small
            disabled={!text.trim()}
            loading={send.busy}
            onPress={() => void send.run()}
          />
          {sent ? (
            <Text tone="inkMuted" accessibilityLiveRegion="polite">
              {t('social.answerSent')}
            </Text>
          ) : null}
        </View>
      )}
    </Card>
  );
}

/** Un sticker dentro de una historia: se puede votar, responder o abrir. */
export function StickerView({
  story,
  sticker,
  onChange,
  onTyping,
}: {
  story: Story;
  sticker: Sticker;
  onChange: (story: Story) => void;
  /** Se está escribiendo en él: la historia espera. */
  onTyping: (typing: boolean) => void;
}) {
  switch (sticker.kind) {
    case 'encuesta':
      return <PollSticker story={story} sticker={sticker} onChange={onChange} />;
    case 'pregunta':
      return <QuestionSticker story={story} sticker={sticker} onTyping={onTyping} />;
    case 'enlace':
      return (
        <StickerRow
          icon="enlace"
          sticker={sticker}
          onPress={() => void Linking.openURL(sticker.url).catch(() => undefined)}
        />
      );
    case 'lugar':
      return (
        <StickerRow
          icon="ubicacion"
          sticker={sticker}
          onPress={() =>
            router.push({ pathname: '/social/lugar', params: { nombre: sticker.name } })
          }
        />
      );
    case 'musica':
      return <StickerRow icon="reproducir" sticker={sticker} />;
    case 'mencion':
      return (
        <StickerRow
          icon="perfil"
          sticker={sticker}
          onPress={() =>
            router.push({
              pathname: '/social/perfil/[usuario]',
              params: { usuario: sticker.username },
            })
          }
        />
      );
  }
}

/** Un sticker de una línea, sobre su propia tarjeta para que se lea encima de cualquier foto. */
function StickerRow({
  icon,
  sticker,
  onPress,
}: {
  icon: IconName;
  sticker: Sticker;
  onPress?: () => void;
}) {
  const { colors } = useTheme();
  return (
    <View
      style={{
        backgroundColor: colors.surface1,
        borderRadius: radius.lg,
        paddingHorizontal: space[4],
      }}
    >
      <ListItem
        icon={icon}
        title={stickerSummary(sticker)}
        chevron={Boolean(onPress)}
        last
        onPress={onPress}
      />
    </View>
  );
}

type Fields = Record<string, string>;

const FIELDS: Record<StickerKind, string[]> = {
  encuesta: ['question'],
  pregunta: ['prompt'],
  enlace: ['url'],
  lugar: ['name'],
  musica: ['title', 'artist'],
  mencion: ['username'],
};

const FIELD_LABELS: Record<string, string> = {
  question: 'social.pollQuestion',
  prompt: 'social.questionPrompt',
  url: 'social.linkUrl',
  name: 'social.placeName',
  title: 'social.songTitle',
  artist: 'social.songArtist',
  username: 'social.mentionUser',
};

const build = (kind: StickerKind, fields: Fields, options: string[]) =>
  StickerSchema.safeParse({
    kind,
    ...fields,
    ...(kind === 'encuesta' ? { options: options.map((o) => o.trim()).filter(Boolean) } : {}),
    ...(kind === 'mencion' ? { username: (fields.username ?? '').trim().replace(/^@/, '') } : {}),
  });

/** Hoja para rellenar un sticker nuevo (m-soc-historia-crear). */
export function StickerForm({
  kind,
  onAdd,
  onClose,
}: {
  kind: StickerKind;
  onAdd: (sticker: Sticker) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [fields, setFields] = useState<Fields>({});
  const [options, setOptions] = useState(['', '']);
  const [invalid, setInvalid] = useState(false);
  const add = () => {
    const parsed = build(kind, fields, options);
    if (!parsed.success) return setInvalid(true);
    onAdd(parsed.data);
  };
  return (
    <Sheet visible title={t(STICKER_LABELS[kind])} onClose={onClose}>
      <View style={{ gap: space[3] }}>
        {FIELDS[kind].map((field) => (
          <TextField
            key={field}
            label={t(FIELD_LABELS[field]!)}
            value={fields[field] ?? ''}
            onChangeText={(value) => setFields((f) => ({ ...f, [field]: value }))}
            autoCapitalize={field === 'url' || field === 'username' ? 'none' : 'sentences'}
            keyboardType={field === 'url' ? 'url' : 'default'}
          />
        ))}
        {kind === 'encuesta'
          ? options.map((option, i) => (
              <TextField
                key={i}
                label={t('social.pollOption', { index: i + 1 })}
                value={option}
                onChangeText={(value) =>
                  setOptions((list) => list.map((o, j) => (j === i ? value : o)))
                }
              />
            ))
          : null}
        {kind === 'encuesta' && options.length < POLL_OPTIONS.max ? (
          <Button
            label={t('social.addOption')}
            variant="secondary"
            small
            onPress={() => setOptions((list) => [...list, ''])}
          />
        ) : null}
        {invalid ? <ErrorText>{t('social.stickerInvalid')}</ErrorText> : null}
        <Button label={t('social.addSticker')} block onPress={add} />
      </View>
    </Sheet>
  );
}
