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

/** Mensajes de este móvil para «Descargar mis datos»: con quién es cada uno y sin claves. */
export async function exportMessages(
  runtime: Pick<MessagingRuntime, 'allMessages' | 'displayName'>,
): Promise<ExportedMessage[]> {
  const messages = await runtime.allMessages();
  const names = new Map<string, string>();
  for (const peerId of new Set(messages.map((m) => m.peerId))) {
    names.set(peerId, await runtime.displayName(peerId).catch(() => peerId));
  }
  return messages.map((m) => ({
    ...m,
    with: names.get(m.peerId) ?? m.peerId,
    body: withoutKeys(m.body),
  }));
}
