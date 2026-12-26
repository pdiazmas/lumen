import { IdSchema } from '@lumen/contracts';
import { useLocalSearchParams } from 'expo-router';
import { useCallback } from 'react';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging, useMessagingData } from '@/messaging/state';

/** El mensaje que dice el `id` de la ruta, si está en este móvil. */
export function useRouteMessage() {
  const id = IdSchema.safeParse(useLocalSearchParams<{ id?: string }>().id).data;
  const runtime = useMessaging((s) => s.runtime);
  const message = useMessagingData(
    useCallback((r: MessagingRuntime) => (id ? r.message(id) : Promise.resolve(null)), [id]),
  );
  return { runtime, message };
}
