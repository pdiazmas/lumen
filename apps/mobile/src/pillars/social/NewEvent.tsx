import {
  EVENT_DESCRIPTION_MAX,
  EVENT_GUESTS_MAX,
  EVENT_PLACE_MAX,
  EVENT_TITLE_MAX,
  EventCreateSchema,
} from '@lumen/contracts';
import { Switch, Text, TextField } from '@lumen/ui';
import { router } from 'expo-router';
import { useState } from 'react';
import { ErrorText } from '@/shell/ErrorText';
import { useTranslation } from 'react-i18next';
import { useAction } from '@/api/useAction';
import { EditScreen } from '@/shell/EditScreen';
import { SectionTitle } from '@/shell/ListSection';
import { isoDay, maskDay, maskTime } from '@/shell/masks';
import { eventsApi } from './eventsApi';
import { PeoplePicker } from './PeoplePicker';

/** Día y hora escritos en el móvil → instante ISO, o `null` si aún no son una fecha. */
function startOf(day: string, time: string): Date | null {
  const iso = isoDay(day);
  const date = new Date(`${iso}T${time}:00`);
  if (time.length !== 5 || Number.isNaN(date.getTime())) return null;
  // «31/02» no falla: el móvil lo pasa a marzo.
  return dayOfMonth(iso) === date.getDate() ? date : null;
}
const dayOfMonth = (iso: string) => Number(iso.slice(-2));

/**
 * Crear un evento (SOC-22): qué, dónde y cuándo, a quién se invita de entre quienes te siguen y si
 * lleva bote común para los gastos.
 */
export default function NewEvent() {
  const { t } = useTranslation();
  const [title, setTitle] = useState('');
  const [place, setPlace] = useState('');
  const [day, setDay] = useState('');
  const [time, setTime] = useState('');
  const [description, setDescription] = useState('');
  const [guests, setGuests] = useState<string[]>([]);
  const [pot, setPot] = useState(false);
  const start = startOf(day, time);
  const past = start !== null && start.getTime() <= Date.now();
  // Con el día y la hora completos ya se sabe si valen.
  const written = day.length === 10 && time.length === 5;
  const wrongDate = written && !start ? 'badDate' : past ? 'pastDate' : null;
  const body = EventCreateSchema.safeParse({
    title,
    place,
    startsAt: start?.toISOString(),
    description,
    guests,
    pot,
  });
  const save = useAction(async () => {
    if (!body.success) return;
    const event = await eventsApi.create(body.data);
    router.replace({ pathname: '/social/eventos/[id]', params: { id: event.id } });
  });
  // Día y hora van arriba: con el teclado numérico abierto, el pie no llega a taparlos.
  return (
    <EditScreen title={t('social.events.create')} save={save} canSave={body.success && !past}>
      <TextField
        label={t('social.events.name')}
        value={title}
        onChangeText={setTitle}
        maxLength={EVENT_TITLE_MAX}
      />
      <TextField
        label={t('social.events.day')}
        help={t('social.events.dayHelp')}
        value={day}
        onChangeText={(value) => setDay(maskDay(value))}
        keyboardType="number-pad"
        maxLength={10}
      />
      <TextField
        label={t('social.events.time')}
        help={t('social.events.timeHelp')}
        error={wrongDate ? t(`social.events.${wrongDate}`) : undefined}
        value={time}
        onChangeText={(value) => setTime(maskTime(value))}
        keyboardType="number-pad"
        maxLength={5}
      />
      <TextField
        label={t('social.events.place')}
        value={place}
        onChangeText={setPlace}
        maxLength={EVENT_PLACE_MAX}
      />
      <TextField
        label={t('social.events.details')}
        help={t('common.optional')}
        value={description}
        onChangeText={setDescription}
        maxLength={EVENT_DESCRIPTION_MAX}
        multiline
      />
      <SectionTitle>{t('social.events.guests')}</SectionTitle>
      <Text tone="inkMuted">{t('social.events.guestsText')}</Text>
      <PeoplePicker
        list="seguidores"
        selected={guests}
        onChange={setGuests}
        max={EVENT_GUESTS_MAX}
      />
      <Switch
        label={t('social.events.pot')}
        description={t('social.events.potText')}
        value={pot}
        onChange={setPot}
        last
      />
      {save.errorCode === 'FORBIDDEN' ? (
        <ErrorText>{t('social.events.onlyFollowers')}</ErrorText>
      ) : null}
    </EditScreen>
  );
}
