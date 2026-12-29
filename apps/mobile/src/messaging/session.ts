import type { OlmEngine } from '@lumen/crypto/engine';
import { AppState, Platform } from 'react-native';
import { callsApi } from '@/calls/api';
import { callEngine } from '@/calls/callEngine';
import { CallManager } from '@/calls/manager';
import { pillarChatRules } from '@/pillars/chatRules';
import { browserNoticesOn } from '@/shell/browserNotices';
import { useSession } from '@/state/session';
import { cancelEventReminders } from './reminders';
import { directoryApi, messagingApi } from './api';
import { attachmentFiles, wipeAttachmentFiles } from './attachments';
import { backupIfDue } from './backup';
import { isPicking } from './media';
import { openMessagingStore } from './localStore';
import { withModeSettings } from './modeRules';
import { leaveNoticeVault } from './noticeVault';
import { MessagingRuntime } from './runtime';
import type { OpenOptions } from './store';
import { connectStream } from './stream';

/** Cada cuánto se borran los mensajes temporales caducados (MSG-06). */
const PURGE_MS = 60_000;
/** Cada cuánto se reintenta lo que está por salir: un corte breve no llega a cerrar el canal (ROB-12). */
const OUTBOX_RETRY_MS = 15_000;
/** Cada cuánto se mira, como mucho, si toca hacer la copia diaria. */
const BACKUP_RETRY_MS = 3600_000;
/** Cuánto se espera al canal de tiempo real antes de descargar sin él. */
const FIRST_SYNC_WAIT_MS = 2_000;

/**
 * Mensajería cifrada en marcha: base local, alta del dispositivo, llamadas, copia, purga de
 * temporales y aviso de mensajes nuevos. `state.ts` lo carga solo donde puede haber chat cifrado.
 */
export async function startEncryptedMessaging(
  accountId: string,
  engine: OlmEngine,
  options: Omit<OpenOptions, 'onOther'>,
) {
  const store = await openMessagingStore(accountId, {
    ...options,
    onOther: wipeAttachmentFiles,
  });
  const runtime = new MessagingRuntime({
    accountId,
    engine,
    api: messagingApi,
    store,
    files: attachmentFiles,
    profiles: directoryApi.profiles,
    rules: withModeSettings(pillarChatRules()),
    dropReminders: cancelEventReminders,
  });
  // La primera descarga la pide el canal al conectar: así no se pierde nada de lo que llegue entre
  // medias ni se descarga dos veces. Si el canal tarda, se descarga igual pasado un momento.
  let started = false;
  let synced = false;
  const sync = () => {
    if (!started) return;
    synced = true;
    void runtime.sync().catch(() => undefined);
  };
  const stream = connectStream(() => useSession.getState().tokens?.accessToken ?? null, sync);
  // iOS puede abrir la app sin enseñarla para recoger avisos (D-293): un canal abierto ahí diría que
  // hay alguien mirando, y el siguiente mensaje no avisaría.
  if (Platform.OS !== 'web' && AppState.currentState === 'background') stream.sleep();
  try {
    await runtime.start({ sync: false });
  } catch (error) {
    stream.close();
    await store.close();
    throw error;
  }
  started = true;
  // Lo caducado con la app cerrada no se llega a ver (PRI-20).
  await runtime.purgeExpired().catch(() => undefined);
  // Al dejar la app, los avisos se quedan con lo que hace falta para decir quién escribe (D-299).
  const leaveVault = () => void leaveNoticeVault(runtime, store).catch(() => undefined);
  leaveVault();
  const fallback = setTimeout(() => {
    if (!synced) sync();
  }, FIRST_SYNC_WAIT_MS);
  const calls = callEngine && new CallManager({ runtime, api: callsApi, engine: callEngine });
  // También al volver a la app: quien no la cierra nunca estaría días sin copia (R8A-04).
  let backedUp = 0;
  const backup = () => {
    if (Date.now() - backedUp < BACKUP_RETRY_MS) return;
    backedUp = Date.now();
    void backupIfDue(runtime).catch(() => undefined);
  };
  backup();
  const purge = setInterval(() => void runtime.purgeExpired().catch(() => undefined), PURGE_MS);
  const outbox = setInterval(() => void runtime.flushPending(), OUTBOX_RETRY_MS);
  // Al volver a primer plano: descargar lo pendiente y rehacer la conexión si el sistema la cortó.
  const foreground = AppState.addEventListener('change', (state) => {
    if (state === 'active') {
      void runtime.purgeExpired().catch(() => undefined);
      stream.wake();
      backup();
    }
    // Los chats ocultos no se quedan a la vista al dejar el móvil (MSG-07).
    if (state === 'background' && !isPicking()) runtime.hideAgain();
    if (state === 'background') leaveVault();
    // En una llamada la app sigue viva y ha de enterarse de que el otro cuelga. En el navegador, mirar
    // otra pestaña solo es dejar la app si este recibe avisos (D-294).
    const canBeTold = Platform.OS !== 'web' || browserNoticesOn();
    if (state === 'background' && canBeTold && !calls?.store.getState().call) stream.sleep();
  });
  const stop = async () => {
    clearInterval(purge);
    clearInterval(outbox);
    clearTimeout(fallback);
    foreground.remove();
    stream.close();
    void calls?.dispose().catch(() => undefined);
    await store.close();
  };
  return { runtime, calls, stop };
}
