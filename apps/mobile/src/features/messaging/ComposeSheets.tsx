import {
  EventSchema,
  MAX_POLL_OPTIONS,
  PollSchema,
  type ChatEvent,
  type Poll,
} from '@lumen/contracts';
import { Button, StatusText, Sheet, Switch, TextField } from '@lumen/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { OffensiveWarning } from './OffensiveWarning';
import { useFormatDate } from '@/shell/useFormatDate';

interface ComposeProps<T> {
  onClose: () => void;
  onSend: (value: T) => void;
  busy: boolean;
  /** Lo que el modo pide avisar antes de enviar (CIT-21). */
  screened: (value: T) => boolean;
  /** Por qué no se ha enviado: la hoja sigue abierta con lo escrito. */
  error: string | null;
}

/** El botón de enviar, o el aviso de que lo escrito puede ofender. Cambiarlo quita el aviso. */
function SendButton<T>({
  label,
  value,
  busy,
  screened,
  onSend,
}: Pick<ComposeProps<T>, 'busy' | 'screened' | 'onSend'> & { label: string; value: T | null }) {
  const [warned, setWarned] = useState<string | null>(null);
  const written = JSON.stringify(value);
  if (value && warned === written)
    return <OffensiveWarning onEdit={() => setWarned(null)} onSend={() => onSend(value)} />;
  return (
    <Button
      label={label}
      block
      loading={busy}
      onPress={value ? () => (screened(value) ? setWarned(written) : onSend(value)) : undefined}
    />
  );
}

/** Nueva encuesta (MSG-13): pregunta, de 2 a 12 opciones y si se puede elegir más de una. */
export function PollSheet({ onClose, error, ...send }: ComposeProps<Poll>) {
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
      <StatusText message={error} />
      <SendButton label={t('messages.sendPoll')} value={poll.data ?? null} {...send} />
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
  // Una hora imposible (21:75), o que no existe porque ese día cambia la hora, acaba en otra.
  const same =
    date.getMonth() === month - 1 &&
    date.getDate() === day &&
    date.getHours() === hour &&
    date.getMinutes() === minute;
  return same ? date : null;
}

/** Mañana a las 21:00 en ese formato: un ejemplo fijo acaba en el pasado (R4B-10). */
function exampleDate(): string {
  const d = new Date(Date.now() + 86_400_000);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()} 21:00`;
}

/** Nuevo evento (MSG-14): título, fecha y hora, y lugar si se quiere. */
export function EventSheet({ onClose, error, ...send }: ComposeProps<ChatEvent>) {
  const { t } = useTranslation();
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('');
  const when = useFormatDate({ dateStyle: 'full', timeStyle: 'short' });
  const [example] = useState(exampleDate);
  /** Mientras se escribe, una fecha a medias no es un error. */
  const [checked, setChecked] = useState(false);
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
        label={t('messages.eventDate', { example })}
        value={date}
        onChangeText={(text) => {
          setDate(text);
          setChecked(false);
        }}
        onBlur={() => setChecked(true)}
        keyboardType="numbers-and-punctuation"
      />
      <StatusText
        message={checked && date && !future ? t('messages.invalidDate', { example }) : null}
      />
      {/* Con todas las letras: 03/04 no es el mismo día para todo el mundo. */}
      <StatusText tone="inkMuted" message={future ? when(startsAt.toISOString()) : null} />
      <TextField
        label={t('messages.eventPlace')}
        value={place}
        onChangeText={setPlace}
        maxLength={200}
      />
      <StatusText message={error} />
      <SendButton
        label={t('messages.sendEvent')}
        value={(future && event.data) || null}
        {...send}
      />
    </Sheet>
  );
}
