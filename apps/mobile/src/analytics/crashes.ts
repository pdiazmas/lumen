import { APP_CONTRACT, CRASH_FRAMES_MAX, type CrashReport } from '@lumen/contracts';
import { Platform } from 'react-native';
import { secureValue } from '@/state/secureValue';
import { authedRequest, onSignOut, useSession } from '@/state/session';
import { analyticsAllowed } from './track';

/** El último cierre de la app: no da tiempo a mandarlo, así que sale al volver a abrirla. */
const pending = secureValue<CrashReport>('lumen.crash');

/** `at pintar (http://…/index.bundle?dev=true:12:34)` → `pintar index.bundle:12:34`. */
function frameOf(line: string): string[] {
  const [, name = '', place] = /^\s*(?:at )?(.*?)[ @]?\(?([^\s()@]+:\d+:\d+)\)?$/.exec(line) ?? [];
  if (!place) return [];
  const file = place
    .split('/')
    .at(-1)!
    .replace(/\?.*?(?=:\d+:\d+$)/, '');
  const text = `${name.replace(/^address$|\(|\)|address at/g, '').trim()} ${file}`.trim();
  return [text.replace(/[^\w$.<>[\]()/@: -]/g, '').slice(0, 160)].filter(Boolean);
}

/** Qué falló y dónde. El mensaje se queda en el móvil: puede llevar lo que alguien escribía. */
export function describeCrash(error: unknown, screen: string, fatal: boolean): CrashReport {
  const { name, stack } = error instanceof Error ? error : new Error();
  return {
    kind: /^\w{1,60}$/.test(name) ? name : 'Error',
    screen: /^[\w()[\]/.-]{0,120}$/.test(screen) ? screen : '',
    fatal,
    platform: Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'web',
    contract: APP_CONTRACT,
    frames: (stack ?? '').split('\n').flatMap(frameOf).slice(0, CRASH_FRAMES_MAX),
  };
}

async function send(report: CrashReport): Promise<void> {
  if (useSession.getState().status !== 'signedIn' || !(await analyticsAllowed())) return;
  await authedRequest('/v1/events/crash', { method: 'POST', body: report });
}

/** Una pantalla ha fallado al pintarse y la app sigue. */
export const reportCrash = (error: unknown, screen = ''): void =>
  void send(describeCrash(error, screen, false)).catch(() => undefined);

/** Manda, si se aceptó la analítica, el cierre que quedó apuntado. Se intenta una sola vez. */
export async function sendPendingCrash(): Promise<void> {
  const report = await pending.load().catch(() => null);
  if (!report) return;
  await pending.clear().catch(() => undefined);
  await send(report).catch(() => undefined);
}

/** Apunta los errores que cierran la app antes de dejar que la cierren. */
export function watchCrashes(): void {
  // Solo existe en el móvil: en la web un error suelto no cierra nada.
  const utils = (globalThis as { ErrorUtils?: typeof ErrorUtils }).ErrorUtils;
  const before = utils?.getGlobalHandler();
  utils?.setGlobalHandler((error, fatal) => {
    if (!fatal) return before?.(error, fatal);
    void pending
      .save(describeCrash(error, '', true))
      .catch(() => undefined)
      .then(() => before?.(error, fatal));
  });
}

onSignOut(() => void pending.clear().catch(() => undefined));
