import type { OlmEngine } from '@lumen/crypto/engine';
import { AppState } from 'react-native';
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
export async function startEncryptedMessaging(accountId: string, engine: OlmEngine) {
  const runtime = new MessagingRuntime({
    accountId,
    engine,
    api: messagingApi,
    store: await openMessagingStore(),
    files: nativeAttachmentFiles,
    profiles: directoryApi.profile,
    rules: pillarChatRules(),
  });
  // El canal se abre antes de arrancar: lo que llegue entre la primera descarga y la conexión no se
  // pierde, y su aviso de «conectado» no repite la descarga que ya hace el arranque.
  let started = false;
  const stream = connectStream(
    () => useSession.getState().tokens?.accessToken ?? null,
    () => {
      if (started) void runtime.sync().catch(() => undefined);
    },
  );
  try {
    await runtime.start();
  } catch (error) {
    stream.close();
    throw error;
  }
  started = true;
  const calls = new CallManager({ runtime, api: callsApi, engine: liveKitEngine });
  void backupIfDue(runtime).catch(() => undefined);
  const purge = setInterval(() => void runtime.purgeExpired().catch(() => undefined), PURGE_MS);
  // Al volver a primer plano: descargar lo pendiente y rehacer la conexión si el sistema la cortó.
  const foreground = AppState.addEventListener('change', (state) => {
    if (state === 'active') stream.wake();
  });
  const stop = () => {
    clearInterval(purge);
    foreground.remove();
    stream.close();
  };
  return { runtime, calls, stop };
}
