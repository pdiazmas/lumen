import type { ModePolicies } from '@/messaging/runtime';
import { ApiError } from '@/api/client';
import { useSession } from '@/state/session';
import { citasApi } from './api';

/** Cada cuánto se vuelven a pedir los matches, y lo mínimo entre dos peticiones. */
const REFRESH_MS = 60_000;
const MIN_REFRESH_MS = 5_000;

let known: { accountId: string; ids: ReadonlySet<string>; at: number } | null = null;

const currentAccount = () => useSession.getState().account?.id ?? null;
const age = () => (known ? Date.now() - known.at : Infinity);

/** Guarda los matches de la cuenta abierta (al cargar la lista de matches o al deshacer uno). */
export function rememberMatches(ids: Iterable<string>) {
  const accountId = currentAccount();
  known = accountId ? { accountId, ids: new Set(ids), at: Date.now() } : null;
}

async function load(): Promise<void> {
  try {
    rememberMatches((await citasApi.matches()).matches.map((m) => m.profile.accountId));
  } catch (e) {
    // Sin perfil de Citas no hay ningún match.
    if (e instanceof ApiError && e.code === 'NOT_FOUND') rememberMatches([]);
    else throw e;
  }
}

/** ¿Hay match con esta persona? Si no lo sabe, vuelve a preguntar al servidor. */
async function isMatch(peerId: string): Promise<boolean> {
  if (known?.accountId !== currentAccount() || age() > REFRESH_MS) await load();
  if (known?.ids.has(peerId)) return true;
  if (age() > MIN_REFRESH_MS) await load();
  return known?.ids.has(peerId) ?? false;
}

/** El chat en modo Citas solo existe con un match (CIT-10): sin él no llega y se borra (CIT-38). */
export const modePolicies: ModePolicies = { dating: isMatch };

/** Tras deshacer un match o bloquear: el chat con esa persona ya no se permite. */
export function forgetMatch(peerId: string) {
  if (known) rememberMatches([...known.ids].filter((id) => id !== peerId));
}
