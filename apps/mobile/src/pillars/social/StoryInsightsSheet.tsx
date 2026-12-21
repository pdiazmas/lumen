import type { Story } from '@lumen/contracts';
import { ListItem, Sheet, Text, space } from '@lumen/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useResource } from '@/api/useResource';
import { storiesApi } from './api';
import { nameOf } from './ProfileHeader';

/** Quién ha visto la historia, votos y respuestas: solo la autora (SOC-08). */
export function StoryInsightsSheet({ story, onClose }: { story: Story; onClose: () => void }) {
  const { t } = useTranslation();
  const load = useCallback(() => storiesApi.insights(story.id), [story.id]);
  const { data } = useResource(load);
  const poll = story.stickers.find((s) => s.kind === 'encuesta');
  return (
    <Sheet visible title={t('social.storyActivity')} onClose={onClose}>
      <View style={{ gap: space[3] }}>
        {poll && data?.votes ? (
          <Text>{poll.options.map((o, i) => `${o}: ${data.votes?.[i] ?? 0}`).join(' · ')}</Text>
        ) : null}
        <Text variant="titleSm">{t('social.answers')}</Text>
        {data?.answers.map((a, i) => (
          <ListItem key={`${a.at}-${i}`} title={a.text} subtitle={nameOf(a.author)} />
        ))}
        <Text variant="titleSm">{t('social.viewers', { count: data?.viewers.length ?? 0 })}</Text>
        {data && !data.viewers.length ? <Text tone="inkMuted">{t('social.noViewers')}</Text> : null}
        {data?.viewers.map((p) => (
          <ListItem key={p.accountId} title={nameOf(p)} subtitle={`@${p.username}`} />
        ))}
      </View>
    </Sheet>
  );
}
