import { HIGHLIGHT_TITLE_MAX, type Story } from '@lumen/contracts';
import { Button, Text, TextField, space, useTheme } from '@lumen/ui';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import { useAction } from '@/api/useAction';
import { unlessGone } from '@/api/unlessGone';
import { useResource } from '@/api/useResource';
import { useFormatDate } from '@/shell/useFormatDate';
import { storiesApi } from './api';
import { leave } from './navigation';
import { ConfirmSheet } from '@/shell/ConfirmSheet';
import { BackButton } from '@/shell/BackButton';
import { EditScreen } from '@/shell/EditScreen';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { MediaImage } from './MediaImage';

/** Historia propia que se puede marcar para la destacada. */
function StoryOption({
  story,
  selected,
  onToggle,
}: {
  story: Story;
  selected: boolean;
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  const { colors } = useTheme();
  const date = useFormatDate({ dateStyle: 'medium' });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('social.storyOfDay', { date: date(story.createdAt) })}
      accessibilityState={{ selected }}
      onPress={onToggle}
      style={{
        width: '31%',
        aspectRatio: 9 / 16,
        borderRadius: 12,
        overflow: 'hidden',
        borderWidth: 3,
        borderColor: selected ? colors.ink : 'transparent',
      }}
    >
      <MediaImage id={story.media.id} poster style={{ width: '100%', height: '100%' }} />
    </Pressable>
  );
}

/** Crear o editar una destacada: nombre y qué historias guarda (SOC-09). */
export default function HighlightEdit() {
  const { t } = useTranslation();
  const { id, historia } = useLocalSearchParams<{ id?: string; historia?: string }>();
  const load = useCallback(
    async () => ({
      mine: (await storiesApi.mine()).stories,
      current: id ? await storiesApi.highlight(id) : null,
    }),
    [id],
  );
  const { data, failed, missing, reload } = useResource(load);
  const [title, setTitle] = useState('');
  const [selected, setSelected] = useState<string[]>(historia ? [historia] : []);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => {
    if (!data?.current) return;
    setTitle(data.current.title);
    const saved = data.current.stories.map((s) => s.id);
    // Se llega desde una historia para añadirla a esta destacada.
    setSelected(historia && !saved.includes(historia) ? [...saved, historia] : saved);
  }, [data, historia]);
  const save = useAction(async () => {
    await storiesApi.saveHighlight(id ?? null, { title: title.trim(), storyIds: selected });
    leave();
  });
  const heading = t(id ? 'social.editHighlight' : 'social.newHighlightTitle');
  const toggle = (storyId: string) =>
    setSelected((list) =>
      list.includes(storyId) ? list.filter((x) => x !== storyId) : [...list, storyId],
    );
  if (!data) {
    return (
      <Screen
        loading
        failed={failed && !missing}
        missing={missing}
        onRefresh={reload}
        header={<ScreenHeader title={heading} leading={<BackButton />} />}
      >
        {null}
      </Screen>
    );
  }
  return (
    <EditScreen title={heading} save={save} canSave={!!title.trim() && selected.length > 0}>
      <TextField
        label={t('social.highlightTitle')}
        value={title}
        onChangeText={setTitle}
        maxLength={HIGHLIGHT_TITLE_MAX}
      />
      <Text variant="titleSm">{t('social.highlightStories')}</Text>
      {!data.mine.length ? <Text tone="inkMuted">{t('social.noStories')}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space[2] }}>
        {data.mine.map((story) => (
          <StoryOption
            key={story.id}
            story={story}
            selected={selected.includes(story.id)}
            onToggle={() => toggle(story.id)}
          />
        ))}
      </View>
      {id ? (
        <Button
          label={t('social.deleteHighlight')}
          variant="secondary"
          onPress={() => setConfirm(true)}
        />
      ) : null}
      {confirm && id ? (
        <ConfirmSheet
          title={t('social.deleteHighlight')}
          text={t('social.deleteHighlightText')}
          danger
          onClose={() => setConfirm(false)}
          onConfirm={async () => {
            await unlessGone(storiesApi.removeHighlight(id));
            leave();
          }}
        />
      ) : null}
    </EditScreen>
  );
}
