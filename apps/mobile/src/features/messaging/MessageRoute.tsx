import { IdSchema } from '@lumen/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, type ReactNode } from 'react';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging, useMessagingData } from '@/messaging/state';
import type { StoredMessage } from '@/messaging/store';
import { HiddenGate } from './HiddenGate';
import { MessagingFallback, MissingScreen } from './MessagingGate';

/**
 * Pantalla de un mensaje de este móvil. Si su chat está oculto pide antes el código; si el mensaje ya
 * no está o no es de los que admite (`accepts`), se dice.
 */
export function MessageRoute<M extends StoredMessage>({
  title,
  param = 'id',
  accepts,
  children,
}: {
  title: string;
  /** El parámetro de la ruta que dice qué mensaje es. */
  param?: string;
  accepts: (message: StoredMessage) => message is M;
  children: (runtime: MessagingRuntime, message: M) => ReactNode;
}) {
  const id = IdSchema.safeParse(useLocalSearchParams<Record<string, string>>()[param]).data;
  const runtime = useMessaging((s) => s.runtime);
  // Dentro de un objeto: así «no está» no se confunde con «se está leyendo».
  const read = useMessagingData(
    useCallback(
      async (r: MessagingRuntime) => ({ message: id ? await r.message(id) : null }),
      [id],
    ),
  );
  if (!runtime || !read) return <MessagingFallback title={title} />;
  const { message } = read;
  if (!message || !accepts(message)) return <MissingScreen title={title} />;
  return (
    <HiddenGate runtime={runtime} peerId={message.peerId} mode={message.mode}>
      {children(runtime, message)}
    </HiddenGate>
  );
}
