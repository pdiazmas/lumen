import {
  EventSchema,
  MAX_POLL_OPTIONS,
  PollSchema,
  type ChatEvent,
  type Poll,
} from '@lumen/contracts';
import { Button, Sheet, Switch, Text, TextField, space } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ScrollView } from 'react-native';

interface ComposeProps<T> {
  onClose: () => void;
  onSend: (value: T) => void;
}

/** Nueva encuesta (MSG-13): pregunta, de 2 a 12 opciones y si se puede elegir más de una. */
export function PollSheet({ onClose, onSend }: ComposeProps<Poll>) {
  const { t } = useTranslation();
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [multiple, setMultiple] = useState(false);
  const poll = PollSchema.safeParse({
    question,
    options: options.filter((o) => o.trim()),
    multiple,
  });
  return (
    <Sheet visible title={t('messages.poll')} onClose={onClose}>
      <ScrollView contentContainerStyle={{ gap: space[3] }} style={{ maxHeight: 480 }}>
        <TextField
          label={t('messages.question')}
          value={question}
          onChangeText={setQuestion}
          maxLength={300}
        />
        {options.map((option, i) => (
          <TextField
            key={i}
            label={t('messages.option', { n: i + 1 })}
            value={option}
            onChangeText={(v) => setOptions(options.map((o, j) => (j === i ? v : o)))}
            maxLength={100}
          />
        ))}
        {options.length < MAX_POLL_OPTIONS ? (
          <Button
            label={t('messages.addOption')}
            variant="ghost"
            small
            onPress={() => setOptions([...options, ''])}
          />
        ) : null}
        <Switch label={t('messages.multiple')} value={multiple} onChange={setMultiple} last />
      </ScrollView>
      <Button
        label={t('messages.sendPoll')}
        block
        onPress={poll.success ? () => onSend(poll.data) : undefined}
      />
    </Sheet>
  );
}

/** «26/12/2026 21:00» en la hora del móvil. Null si no es una fecha válida. */
export function parseLocalDateTime(value: string): Date | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const [day, month, year, hour, minute] = m.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const date = new Date(year, month - 1, day, hour, minute);
  return date.getMonth() === month - 1 && date.getDate() === day && hour < 24 ? date : null;
}

/** Nuevo evento (MSG-14): título, fecha y hora, y lugar si se quiere. */
export function EventSheet({ onClose, onSend }: ComposeProps<ChatEvent>) {
  const { t } = useTranslation();
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const [place, setPlace] = useState('');
  const startsAt = parseLocalDateTime(date);
  const future = startsAt && startsAt.getTime() > Date.now();
  const event = EventSchema.safeParse({
    title,
    startsAt: startsAt?.toISOString(),
    ...(place.trim() ? { place } : {}),
  });
  return (
    <Sheet visible title={t('messages.event')} onClose={onClose}>
      <TextField
        label={t('messages.eventTitle')}
        value={title}
        onChangeText={setTitle}
        maxLength={100}
      />
      <TextField
        label={t('messages.eventDate')}
        value={date}
        onChangeText={setDate}
        keyboardType="numbers-and-punctuation"
      />
      {date && !future ? <Text tone="danger">{t('messages.invalidDate')}</Text> : null}
      <TextField
        label={t('messages.eventPlace')}
        value={place}
        onChangeText={setPlace}
        maxLength={200}
      />
      <Button
        label={t('messages.sendEvent')}
        block
        onPress={event.success && future ? () => onSend(event.data) : undefined}
      />
    </Sheet>
  );
}
