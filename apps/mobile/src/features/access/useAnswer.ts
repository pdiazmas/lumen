import type { ApprovalClaim } from '@lumen/contracts';
import { useEffect, useRef, useState } from 'react';
import { askPhone } from '@/api/approvals';
import { ApiError } from '@/api/client';

const POLL_MS = 2_500;

type Approved = Extract<ApprovalClaim, { status: 'approved' }>;

/**
 * Espera lo que conteste el móvil a una petición. La respuesta se recoge una sola vez, así que
 * `onApproved` se llama aunque tarde en terminar. Un corte de red no la da por perdida.
 */
export function useAnswer(
  requestId: string | undefined,
  onApproved: (approved: Approved) => Promise<unknown> | void,
): 'waiting' | 'denied' | 'expired' | 'failed' {
  const [ended, setEnded] = useState<{ id: string; as: 'denied' | 'expired' | 'failed' }>();
  const handler = useRef(onApproved);
  handler.current = onApproved;
  useEffect(() => {
    if (!requestId) return;
    let timer: ReturnType<typeof setTimeout>;
    let alive = true;
    const end = (as: 'denied' | 'expired' | 'failed') => alive && setEnded({ id: requestId, as });
    const ask = async () => {
      try {
        const answer = await askPhone.answer(requestId);
        if (answer.status === 'denied') return end('denied');
        if (answer.status === 'approved') {
          if (alive) await Promise.resolve(handler.current(answer)).catch(() => end('failed'));
          return;
        }
      } catch (error) {
        if (error instanceof ApiError && error.code === 'CHALLENGE_EXPIRED') return end('expired');
      }
      if (alive) timer = setTimeout(() => void ask(), POLL_MS);
    };
    timer = setTimeout(() => void ask(), POLL_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [requestId]);
  return ended && ended.id === requestId ? ended.as : 'waiting';
}
