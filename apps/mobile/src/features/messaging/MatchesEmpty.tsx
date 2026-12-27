import { Button, EmptyState } from '@lumen/ui';
import { router } from 'expo-router';
import { useTranslation } from 'react-i18next';

/** Sin chats donde solo se habla con un match: puede haberlos sin haberse escrito, y se abren desde Citas. */
export function MatchesEmpty() {
  const { t } = useTranslation();
  return (
    <EmptyState
      icon="chat"
      title={t('messages.empty')}
      text={t('messages.matchesOnly')}
      action={
        <Button
          label={t('messages.seeMatches')}
          variant="secondary"
          small
          onPress={() => router.push('/citas/matches')}
        />
      }
    />
  );
}
