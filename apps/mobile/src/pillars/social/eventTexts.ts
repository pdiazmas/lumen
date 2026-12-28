import type { SocialEvent } from '@lumen/contracts';
import { useTranslation } from 'react-i18next';
import { useFormatDate } from '@/shell/useFormatDate';

/** Textos comunes de los eventos: cuándo es y en qué estado está para quien mira. */
export function useEventTexts() {
  const { t } = useTranslation();
  const when = useFormatDate({
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeStyle: undefined,
  });
  const hour = useFormatDate({ hour: '2-digit', minute: '2-digit' });
  return {
    when: (event: SocialEvent) =>
      t('social.events.when', { day: when(event.startsAt), time: hour(event.startsAt) }),
    status: (event: SocialEvent) => {
      if (event.cancelled) return t('social.events.cancelled');
      if (event.hosting) return t('social.events.hosting');
      return t(`social.events.answer.${event.answer ?? 'pending'}`);
    },
  };
}
