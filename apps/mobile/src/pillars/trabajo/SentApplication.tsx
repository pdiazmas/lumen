import type { Application } from '@lumen/contracts';
import { Button, Sheet, StatusText, Text, space } from '@lumen/ui';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useResource } from '@/api/useResource';
import { LoadError } from '@/shell/LoadError';
import { Loading } from '@/shell/Loading';
import { trabajoApi } from './api';
import { NewLetter } from './NewLetter';

/** Lo que se envió al inscribirse, para volver a leerlo antes de una entrevista (TRA-10). */
export function SentApplication({
  application,
  onClose,
}: {
  application: Application;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const { data, failed, reload } = useResource(
    useCallback(() => trabajoApi.sentApplication(application.id), [application.id]),
  );
  const [letter, setLetter] = useState<'closed' | 'open' | 'saved'>('closed');
  if (letter === 'open' && data) {
    return (
      <NewLetter
        visible
        text={data.coverLetter}
        onSaved={() => setLetter('saved')}
        onClose={() => setLetter('closed')}
      />
    );
  }
  return (
    <Sheet visible title={t('trabajo.sentTo', { title: application.job.title })} onClose={onClose}>
      {failed ? <LoadError onRetry={reload} /> : null}
      {data || failed ? null : <Loading />}
      {data?.answers.map(({ question, answer }) => (
        <View key={question} style={{ gap: space[1] }}>
          <Text variant="label" tone="inkMuted">
            {question}
          </Text>
          <Text>{answer}</Text>
        </View>
      ))}
      {data?.coverLetter ? (
        <>
          <View style={{ gap: space[1] }}>
            <Text variant="label" tone="inkMuted">
              {t('trabajo.coverLetter')}
            </Text>
            <Text selectable>{data.coverLetter}</Text>
          </View>
          {letter === 'saved' ? (
            <StatusText tone="success" message={t('trabajo.said.letterSaved')} />
          ) : (
            <Button
              label={t('trabajo.keepLetter')}
              variant="secondary"
              block
              onPress={() => setLetter('open')}
            />
          )}
        </>
      ) : null}
      {data && !data.coverLetter && !data.answers.length ? (
        <Text tone="inkMuted">{t('trabajo.sentOnlyProfile')}</Text>
      ) : null}
    </Sheet>
  );
}
