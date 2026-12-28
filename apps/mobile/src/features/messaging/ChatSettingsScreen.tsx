import type { ModeKey } from '@lumen/contracts';
import type { ReactNode } from 'react';
import type { MessagingRuntime } from '@/messaging/runtime';
import { useMessaging } from '@/messaging/state';
import { BackButton } from '@/shell/BackButton';
import { Screen, ScreenHeader } from '@/shell/Screen';
import { HiddenGate } from './HiddenGate';
import { MessagingFallback } from './MessagingGate';
import { useChatParams } from './useChatParams';

export interface ChatScope {
  runtime: MessagingRuntime;
  peerId: string;
  mode: ModeKey;
}

/** Pantalla de ajustes de una conversación de la ruta (contacto o grupo). */
export function ChatSettingsScreen({
  title,
  children,
}: {
  title: string;
  children: (scope: ChatScope) => ReactNode;
}) {
  const { peerId, mode } = useChatParams();
  const runtime = useMessaging((s) => s.runtime);
  if (!peerId || !runtime) return <MessagingFallback title={title} />;
  return (
    <HiddenGate runtime={runtime} peerId={peerId} mode={mode}>
      <Screen header={<ScreenHeader title={title} leading={<BackButton />} />}>
        {children({ runtime, peerId, mode })}
      </Screen>
    </HiddenGate>
  );
}
