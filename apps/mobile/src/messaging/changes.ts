import { EDIT_WINDOW_MS, type ChatContent } from '@lumen/contracts';
import type { StoredMessage } from './store';
import { uuidTime } from './times';

/** Lo que cambia un mensaje que ya está: reaccionar, editar, borrar, votar o decir si se va. */
export type MessageChange = Extract<
  ChatContent,
  { kind: 'reaction' | 'edit' | 'delete' | 'vote' | 'rsvp' }
>;

/** Pone o quita la entrada de una cuenta (reacciones, votos, etiquetas). */
export function setOrDelete<V>(
  record: Record<string, V>,
  key: string,
  value: V | null,
): Record<string, V> {
  const { [key]: _old, ...rest } = record;
  return value === null ? rest : { ...rest, [key]: value };
}

const validChoices = (choices: number[], options: number, multiple: boolean) =>
  new Set(choices).size === choices.length &&
  choices.every((c) => c < options) &&
  (multiple || choices.length <= 1);

/** Cómo queda el mensaje, o null si quien lo pide no puede hacerlo. */
function applied(m: StoredMessage, by: string, change: MessageChange): StoredMessage | null {
  const { body } = m;
  switch (change.kind) {
    case 'reaction':
      return { ...m, reactions: setOrDelete(m.reactions, by, change.emoji) };
    case 'edit':
      return m.senderId === by &&
        body.kind === 'text' &&
        Date.parse(change.sentAt) - Date.parse(m.sentAt) <= EDIT_WINDOW_MS
        ? { ...m, body: { kind: 'text', text: change.text }, editedAt: change.sentAt }
        : null;
    case 'delete':
      return m.senderId === by
        ? { ...m, body: { kind: 'deleted' }, reactions: {}, transcript: undefined }
        : null;
    case 'vote': {
      const { choices } = change;
      return body.kind === 'poll' &&
        validChoices(choices, body.poll.options.length, body.poll.multiple)
        ? { ...m, votes: setOrDelete(m.votes ?? {}, by, choices.length ? choices : null) }
        : null;
    }
    case 'rsvp':
      return body.kind === 'event' ? { ...m, rsvps: { ...m.rsvps, [by]: change.answer } } : null;
  }
}

/**
 * Aplica el cambio que ha hecho `by`. De cada persona y cada cosa solo vale lo último: el id lleva
 * cuándo se hizo aunque haya esperado; con el reloj adelantado vale la hora del servidor, o no se
 * podría volver a cambiar (R4A-09). Un borrado vale siempre.
 */
export function changeMessage(
  m: StoredMessage,
  by: string,
  change: MessageChange,
): StoredMessage | null {
  const next = applied(m, by, change);
  if (!next || change.kind === 'delete') return next;
  const made = Math.min(uuidTime(change.id), Date.parse(change.sentAt));
  const mark = `${new Date(made).toISOString()} ${change.id}`;
  const key = change.kind === 'edit' ? 'edit' : `${change.kind}:${by}`;
  return (m.marks?.[key] ?? '') < mark ? { ...next, marks: { ...m.marks, [key]: mark } } : null;
}
