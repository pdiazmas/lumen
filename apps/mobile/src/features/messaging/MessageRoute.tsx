import { IdSchema } from '@lumen/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useCallback, type ReactNode } from 'react';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging, useMessagingData } from '@/messaging/state';
import type { StoredMessage } from '@/messaging/store';
import { HiddenGate } from './HiddenGate';
import { MessagingFallback } from './MessagingGate';

/**
 * Pantalla de un mensaje de este móvil. Si su chat está oculto pide antes el código; si el mensaje ya
 * no está o no es de los que admite (`accepts`), queda una pantalla con su título y su «Atrás».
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
  const message = useMessagingData(
    useCallback((r: MessagingRuntime) => (id ? r.message(id) : Promise.resolve(null)), [id]),
  );
  if (!runtime || !message || !accepts(message)) return <MessagingFallback title={title} />;
  return (
    <HiddenGate runtime={runtime} peerId={message.peerId} mode={message.mode}>
      {children(runtime, message)}
    </HiddenGate>
  );
}
