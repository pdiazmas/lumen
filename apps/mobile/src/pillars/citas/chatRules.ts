import type { DatingReportReason, ReportReason } from '@lumen/contracts';
import type { ModeRulesByMode } from '@/messaging/runtime';
import { ApiError } from '@/api/client';
import { useSession } from '@/state/session';
import { citasApi } from './api';

/** Los motivos de denunciar un chat, dichos como los de Citas. */
const DATING_REASON: Record<ReportReason, DatingReportReason> = {
  spam: 'otro',
  harassment: 'mensajes',
  scam: 'estafa',
  explicit: 'fotos',
  other: 'otro',
};

/** Cada cuánto se vuelven a pedir los matches, y lo mínimo entre dos peticiones. */
const REFRESH_MS = 60_000;
const MIN_REFRESH_MS = 5_000;

let known: {
  accountId: string;
  ids: ReadonlySet<string>;
  /** De esos matches, los que ahora no están disponibles: su chat se conserva. */
  suspended: ReadonlySet<string>;
  at: number;
} | null = null;

const currentAccount = () => useSession.getState().account?.id ?? null;
const age = () => (known ? Date.now() - known.at : Infinity);

/** Guarda los matches de la cuenta abierta (al pedirlos o al deshacer uno). */
function rememberMatches(ids: Iterable<string>, suspended: Iterable<string> = []) {
  const accountId = currentAccount();
  known = accountId
    ? { accountId, ids: new Set(ids), suspended: new Set(suspended), at: Date.now() }
    : null;
}

async function load(): Promise<void> {
  try {
    const { accountIds, suspended } = await citasApi.matchIds();
    rememberMatches(accountIds, suspended);
  } catch (e) {
    // Sin perfil de Citas no hay ningún match.
    if (e instanceof ApiError && e.code === 'NOT_FOUND') rememberMatches([]);
    else throw e;
  }
}

/** En pausa no es ni «sí» (no se le escribe) ni «no» (el chat no se borra): falla. */
function isKnown(peerId: string): boolean {
  if (known?.suspended.has(peerId)) throw new Error('En pausa');
  return !!known?.ids.has(peerId);
}

/**
 * ¿Hay match con esta persona? Si no lo sabe, vuelve a preguntar al servidor. Un «no» tira el mensaje
 * y borra el chat, así que solo se da con una lista completa y recién pedida: si no, falla, y el chat
 * se queda como está (OFF2-08).
 */
async function isMatch(peerId: string): Promise<boolean> {
  if (known?.accountId !== currentAccount() || age() > REFRESH_MS) await load();
  if (isKnown(peerId)) return true;
  if (age() <= MIN_REFRESH_MS) throw new Error('Aún no se sabe');
  await load();
  if (isKnown(peerId)) return true;
  if (!known) throw new Error('No se sabe');
  return false;
}

/** Sigue habiendo match, pero uno de los dos no está disponible: no se puede escribir. */
async function isPaused(peerId: string): Promise<boolean> {
  if (known?.accountId !== currentAccount() || age() > REFRESH_MS) await load();
  return !!known?.suspended.has(peerId);
}

/**
 * Chat en modo Citas: solo con un match (CIT-10), y sin él no llega y se borra (CIT-38). Avisa del
 * lenguaje ofensivo (CIT-21) y las fotos y vídeos llegan ocultos (CIT-22).
 */
export const chatRules: ModeRulesByMode = {
  dating: {
    allows: isMatch,
    paused: isPaused,
    screenOffensive: true,
    hideMedia: true,
    // Llega al equipo como perfil de Citas, que es lo que puede retirar, y ya los separa.
    report: async ({ accountId, reason, messages }) => {
      const said = { reason: DATING_REASON[reason], details: null, messages };
      await citasApi.report({ targetId: accountId, ...said });
    },
    // Quien denuncia o bloquea desde el chat deja también de verse en Citas (CIT-24).
    onPart: async (peerId) => {
      await citasApi.unmatch(peerId).catch((e: unknown) => {
        // Bloquear ya lo deshace.
        if (!(e instanceof ApiError && e.code === 'NOT_FOUND')) throw e;
      });
      forgetMatch(peerId);
    },
  },
};

/** Tras deshacer un match o bloquear: el chat con esa persona ya no se permite. */
export function forgetMatch(peerId: string) {
  if (!known) return;
  const others = (ids: ReadonlySet<string>) => [...ids].filter((id) => id !== peerId);
  rememberMatches(others(known.ids), others(known.suspended));
}

/** Con un match recién hecho o abierto, el chat vale ya, aunque la lista guardada sea de antes. */
export function noteMatch(peerId: string) {
  if (known?.accountId === currentAccount()) known.ids = new Set([...known.ids, peerId]);
}
