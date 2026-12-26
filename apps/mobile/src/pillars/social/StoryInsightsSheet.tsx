import type { Story } from '@lumen/contracts';
import { ListItem, Sheet, Text, space } from '@lumen/ui';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useResource } from '@/api/useResource';
import { storiesApi } from './api';
import { LoadError } from '@/shell/LoadError';
import { Loading } from '@/shell/Loading';
import { PersonRow } from './PersonRow';
import { nameOf } from './profileName';

/** Quién ha visto la historia, votos y respuestas: solo la autora (SOC-08). */
export function StoryInsightsSheet({ story, onClose }: { story: Story; onClose: () => void }) {
  const { t } = useTranslation();
  const load = useCallback(() => storiesApi.insights(story.id), [story.id]);
  const { data, failed, reload } = useResource(load);
  const poll = story.stickers.find((s) => s.kind === 'encuesta');
  return (
    <Sheet visible title={t('social.storyActivity')} onClose={onClose}>
      {failed && !data ? <LoadError onRetry={reload} /> : null}
      {!data && !failed ? <Loading /> : null}
      {data ? (
        <View style={{ gap: space[3] }}>
          {poll && data.votes ? (
            <Text>{poll.options.map((o, i) => `${o}: ${data.votes?.[i] ?? 0}`).join(' · ')}</Text>
          ) : null}
          {data.answers.length ? (
            <>
              <Text variant="titleSm">{t('social.answers')}</Text>
              {data.answers.map((a, i) => (
                <ListItem key={`${a.at}-${i}`} title={a.text} subtitle={nameOf(a.author)} />
              ))}
            </>
          ) : null}
          <Text variant="titleSm">{t('social.viewers', { count: data.viewers.length })}</Text>
          {!data.viewers.length ? <Text tone="inkMuted">{t('social.noViewers')}</Text> : null}
          {data.viewers.map((p, i) => (
            <PersonRow key={p.accountId} person={p} last={i === data.viewers.length - 1} />
          ))}
        </View>
      ) : null}
    </Sheet>
  );
}
