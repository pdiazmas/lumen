import { ApiError } from '@/api/client';
import { directoryApi } from '@/messaging/api';
import type { ModeRulesByMode } from '@/messaging/runtime';
import { useSession } from '@/state/session';
import { socialApi } from './api';

/** Lo que vale una respuesta: varios mensajes seguidos de alguien no la piden cada vez. */
const KEEP_MS = 60_000;
let known = { accountId: '', answers: new Map<string, { follows: boolean; at: number }>() };

async function ask(peerId: string): Promise<boolean> {
  const [profile] = await directoryApi.profiles([peerId]);
  if (!profile) return false;
  try {
    return (await socialApi.profile(profile.username)).relation.followsYou;
  } catch (error) {
    // Sin perfil en Social no puede seguir a nadie.
    if (error instanceof ApiError && error.code === 'NOT_FOUND') return false;
    throw error;
  }
}

/** ¿Te sigue esta persona? Si no se puede saber, falla, y lo suyo llega como solicitud. */
async function followsYou(peerId: string): Promise<boolean> {
  const accountId = useSession.getState().account?.id ?? '';
  if (known.accountId !== accountId) known = { accountId, answers: new Map() };
  const { answers } = known;
  const last = answers.get(peerId);
  if (last && Math.abs(Date.now() - last.at) < KEEP_MS) return last.follows;
  const follows = await ask(peerId);
  answers.set(peerId, { follows, at: Date.now() });
  return follows;
}

/** Con «Quién puede escribirte: Seguidores», quién lo es (NUC-10). */
export const chatRules: ModeRulesByMode = { social: { follows: followsYou } };
