import type { MessagingRuntime } from '@/messaging/runtime';
import type { MessageBody, StoredMessage } from '@/messaging/store';

/** Contenido de un mensaje sin las claves que abren sus archivos en el servidor. */
type ExportedBody =
  | Exclude<MessageBody, { kind: 'attachment' }>
  | (Omit<Extract<MessageBody, { kind: 'attachment' }>, 'attachment'> & {
      attachment: Omit<Extract<MessageBody, { kind: 'attachment' }>['attachment'], 'key'>;
    });

export type ExportedMessage = Omit<StoredMessage, 'body'> & {
  /** Nombre de la persona o del grupo con quien es la conversación. */
  with: string;
  /** Nombre de quien lo escribió. */
  from: string;
  body: ExportedBody;
};

/**
 * La clave de una foto o nota de voz descifra la copia que guarda el servidor: una copia de datos
 * que sale del móvil no la lleva, ni de lo enviado ni de lo recibido.
 */
function withoutKeys(body: MessageBody): ExportedBody {
  if (body.kind !== 'attachment') return body;
  const { key: _key, ...attachment } = body.attachment;
  return { ...body, attachment };
}

/** Quién aparece en un mensaje además de quien escribe: reacciones, votos, asistencia y avisos. */
const mentioned = ({ senderId, body, reactions, votes, rsvps }: StoredMessage): string[] => [
  senderId,
  ...Object.keys({ ...reactions, ...votes, ...rsvps }),
  ...(body.kind === 'system' ? [body.actorId, ...body.targetIds] : []),
];

/**
 * Mensajes de este móvil para «Descargar mis datos»: con quién es cada uno, quién lo escribió y sin
 * claves. `people` dice de quién es cada identificador de reacciones, votos y avisos.
 */
export async function exportMessages(
  runtime: Pick<MessagingRuntime, 'allMessages' | 'displayName'>,
): Promise<{ messages: ExportedMessage[]; people: Record<string, string> }> {
  const messages = await runtime.allMessages();
  const name = (id: string) => runtime.displayName(id).catch(() => id);
  const people: Record<string, string> = {};
  for (const id of new Set(messages.flatMap(mentioned))) people[id] = await name(id);
  const chats = new Map<string, string>();
  for (const id of new Set(messages.map((m) => m.peerId))) chats.set(id, await name(id));
  return {
    people,
    messages: messages.map((m) => ({
      ...m,
      with: chats.get(m.peerId)!,
      from: people[m.senderId]!,
      body: withoutKeys(m.body),
    })),
  };
}
