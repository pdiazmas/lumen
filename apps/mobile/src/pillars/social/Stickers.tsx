import { POLL_OPTIONS, StickerSchema, type Sticker, type Story } from '@lumen/contracts';
import { Button, Card, ListItem, Sheet, Text, TextField, space } from '@lumen/ui';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import { useState } from 'react';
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
            disabled={story.own || story.poll?.voted != null}
            accessibilityState={{ selected: story.poll?.voted === i }}
            onPress={() => void vote.run(i)}
          />
        ))}
      </View>
    </Card>
  );
}

function QuestionSticker({
  story,
  sticker,
}: {
  story: Story;
  sticker: Extract<Sticker, { kind: 'pregunta' }>;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [sent, setSent] = useState(false);
  const send = useAction(async () => {
    await storiesApi.answer(story.id, text.trim());
    setText('');
    setSent(true);
  });
  return (
    <Card title={sticker.prompt}>
      {story.own ? null : (
        <View style={{ gap: space[2] }}>
          <TextField
            label={t('social.answerPlaceholder')}
            value={text}
            onChangeText={setText}
            maxLength={200}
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
}: {
  story: Story;
  sticker: Sticker;
  onChange: (story: Story) => void;
}) {
  switch (sticker.kind) {
    case 'encuesta':
      return <PollSticker story={story} sticker={sticker} onChange={onChange} />;
    case 'pregunta':
      return <QuestionSticker story={story} sticker={sticker} />;
    case 'enlace':
      return (
        <ListItem
          icon="enlace"
          title={stickerSummary(sticker)}
          chevron
          onPress={() => void Linking.openURL(sticker.url)}
        />
      );
    case 'lugar':
      return <ListItem icon="ubicacion" title={sticker.name} />;
    case 'musica':
      return <ListItem icon="reproducir" title={stickerSummary(sticker)} />;
    case 'mencion':
      return (
        <ListItem
          icon="perfil"
          title={stickerSummary(sticker)}
          chevron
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
        {invalid ? <Text tone="danger">{t('social.stickerInvalid')}</Text> : null}
        <Button label={t('social.addSticker')} block onPress={add} />
      </View>
    </Sheet>
  );
}
