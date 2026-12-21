import type { SignalEngine } from '@lumen/crypto/engine';
import { callsApi } from '@/calls/api';
import { liveKitEngine } from '@/calls/livekit';
import { CallManager } from '@/calls/manager';
import { pillarChatRules } from '@/pillars/chatRules';
import { useSession } from '@/state/session';
import { directoryApi, messagingApi } from './api';
import { nativeAttachmentFiles } from './attachments';
import { backupIfDue } from './backup';
import { MessagingRuntime } from './runtime';
import { openMessagingStore } from './sqliteStore';
import { connectStream } from './stream';

/** Cada cuánto se borran los mensajes temporales caducados (MSG-06). */
const PURGE_MS = 60_000;

/**
 * Mensajería cifrada en marcha: base local, alta del dispositivo, llamadas, copia, purga de
 * temporales y aviso de mensajes nuevos. `state.ts` lo carga solo cuando hay módulo nativo.
 */
export async function startEncryptedMessaging(accountId: string, engine: SignalEngine) {
  const runtime = new MessagingRuntime({
    accountId,
    engine,
    api: messagingApi,
    store: await openMessagingStore(),
    files: nativeAttachmentFiles,
    profiles: directoryApi.profile,
    rules: pillarChatRules(),
  });
  await runtime.start();
  const calls = new CallManager({ runtime, api: callsApi, engine: liveKitEngine });
  void backupIfDue(runtime).catch(() => undefined);
  const purge = setInterval(() => void runtime.purgeExpired().catch(() => undefined), PURGE_MS);
  const disconnect = connectStream(
    () => useSession.getState().tokens?.accessToken ?? null,
    () => void runtime.sync().catch(() => undefined),
  );
  const stop = () => {
    clearInterval(purge);
    disconnect();
  };
  return { runtime, calls, stop };
}
