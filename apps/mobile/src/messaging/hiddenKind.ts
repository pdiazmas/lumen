import { isOffensive } from './offensive';
import type { ModeRules } from './runtime';
import type { MessageBody, StoredMessage } from './store';

/** Todo lo que se lee en un mensaje: también la pregunta y las opciones de una encuesta, o un evento. */
export function wordsOf(body: MessageBody): string[] {
  switch (body.kind) {
    case 'text':
      return [body.text];
    case 'attachment':
      return [body.caption ?? ''];
    case 'poll':
      return [body.poll.question, ...body.poll.options];
    case 'event':
      return [body.event.title, body.event.place ?? ''];
    default:
      return [];
  }
}

/** ¿Hay que avisar antes de enviar esto, u ocultarlo al recibirlo (CIT-21)? */
export const isScreened = (rules: ModeRules, body: MessageBody) =>
  !!rules.screenOffensive && wordsOf(body).some(isOffensive);

/**
 * Lo que las reglas del modo ocultan de un mensaje recibido hasta que se toca: textos que parecen
 * ofensivos (CIT-21) y fotos o vídeos (CIT-22).
 */
export function hiddenKind(rules: ModeRules, { mine, body }: StoredMessage) {
  if (mine) return null;
  if (isScreened(rules, body)) return 'offensive';
  const media = body.kind === 'attachment' && ['image', 'video'].includes(body.attachment.type);
  return rules.hideMedia && media ? 'media' : null;
}
