import { EVENT_GUESTS_MAX, type SocialEvent } from '@lumen/contracts';
import { Button, Sheet, StatusText, Text, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';
import { useAction } from '@/api/useAction';
import { eventsApi } from './eventsApi';
import { PeoplePicker } from './PeoplePicker';

/** Invitar a más gente a un evento ya creado (SOC-22). */
export function InviteSheet({
  event,
  onInvited,
  onClose,
}: {
  event: SocialEvent;
  onInvited: (event: SocialEvent) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [guests, setGuests] = useState<string[]>([]);
  const invited = event.guests.map((g) => g.profile.accountId);
  const invite = useAction(async () => {
    onInvited(await eventsApi.invite(event.id, guests));
    onClose();
  });
  return (
    <Sheet visible title={t('social.events.invite')} onClose={onClose}>
      <View style={{ gap: space[3] }}>
        <Text tone="inkMuted">{t('social.events.guestsText')}</Text>
        <PeoplePicker
          list="seguidores"
          selected={guests}
          onChange={setGuests}
          max={EVENT_GUESTS_MAX - invited.length}
          except={invited}
        />
        <StatusText
          message={
            invite.errorCode === 'FORBIDDEN' ? t('social.events.onlyFollowers') : invite.error
          }
        />
        <Button
          label={t('social.events.invite')}
          block
          disabled={!guests.length}
          loading={invite.busy}
          onPress={() => void invite.run()}
        />
      </View>
    </Sheet>
  );
}
