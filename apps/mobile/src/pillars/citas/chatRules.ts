import type { DatingReportReason, MatchIds, ReportReason } from '@lumen/contracts';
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

/** Cada cuánto se vuelven a pedir los matches, y cuánto vale un «no» ya dado. */
const REFRESH_MS = 60_000;
const REFUSED_MS = 5_000;

let known: {
  accountId: string;
  ids: ReadonlySet<string>;
  /** De esos matches, los que ahora no están disponibles: su chat se conserva. */
  suspended: ReadonlySet<string>;
  at: number;
  /** A quién se le ha dicho que no y cuándo: sus mensajes seguidos no piden la lista cada vez. */
  refused: Map<string, number>;
} | null = null;

/** Cuántas veces ha cambiado un match desde este móvil. */
let changes = 0;

const currentAccount = () => useSession.getState().account?.id ?? null;
/** Con el reloj cambiado hacia atrás, lo guardado parecería siempre recién pedido. */
const isStale = () =>
  known?.accountId !== currentAccount() || Math.abs(Date.now() - known.at) > REFRESH_MS;

/** Pide todos los matches de la cuenta abierta, y los guarda. */
export async function loadMatchIds(): Promise<MatchIds> {
  const accountId = currentAccount();
  const before = changes;
  // Cualquier fallo es «no se sabe»: darlo por «ningún match» borraría todos los chats.
  const answer = await citasApi.matchIds();
  // Entre medias se ha cambiado de cuenta: estos matches no son de quien pregunta.
  if (!accountId || accountId !== currentAccount()) throw new Error('Otra cuenta');
  // Se ha hecho o deshecho un match mientras llegaba: puede ser de antes.
  if (before !== changes) return loadMatchIds();
  known = {
    accountId,
    ids: new Set(answer.accountIds),
    suspended: new Set(answer.suspended),
    at: Date.now(),
    refused: known?.accountId === accountId ? known.refused : new Map(),
  };
  return answer;
}

/** En pausa no es ni «sí» (no se le escribe) ni «no» (el chat no se borra): falla. */
function isKnown(peerId: string): boolean {
  if (known?.suspended.has(peerId)) throw new Error('En pausa');
  return !!known?.ids.has(peerId);
}

/**
 * ¿Hay match con esta persona? Un «no» tira el mensaje y borra el chat, así que solo se da con una
 * lista pedida para esta pregunta (o para una de hace un momento sobre la misma persona). Si no se
 * puede pedir, falla, y el chat se queda como está (OFF2-08).
 */
async function isMatch(peerId: string): Promise<boolean> {
  const stale = isStale();
  if (stale) await loadMatchIds();
  if (isKnown(peerId)) return true;
  if (!stale) {
    if (Date.now() - (known?.refused.get(peerId) ?? 0) < REFUSED_MS) return false;
    await loadMatchIds();
    if (isKnown(peerId)) return true;
  }
  known?.refused.set(peerId, Date.now());
  return false;
}

/** Sigue habiendo match, pero uno de los dos no está disponible: no se puede escribir. */
async function isPaused(peerId: string): Promise<boolean> {
  try {
    if (isStale()) await loadMatchIds();
  } catch (e) {
    // Quien no puede usar Citas ahora tampoco puede escribir aquí.
    if (e instanceof ApiError && e.code === 'FORBIDDEN') return true;
    throw e;
  }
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
  changes++;
  if (!known) return;
  const others = (ids: ReadonlySet<string>) => new Set([...ids].filter((id) => id !== peerId));
  known.ids = others(known.ids);
  known.suspended = others(known.suspended);
}

/** Con un match recién hecho o abierto, el chat vale ya, aunque la lista guardada sea de antes. */
export function noteMatch(peerId: string) {
  changes++;
  if (known?.accountId !== currentAccount()) return;
  known.ids = new Set([...known.ids, peerId]);
  known.refused.delete(peerId);
}
