import type { DatingProfile, Discover, LikeRequest } from '@lumen/contracts';
import { useEffect, useRef, useState } from 'react';
import { ActionError } from '@/api/actionError';
import { ApiError } from '@/api/client';
import { useFocusedResource } from '@/api/useFocusedResource';
import { haptic } from '@/shell/haptics';
import { citasApi } from './api';
import { shareApproxLocation } from './location';

export type LikeChoice = Omit<LikeRequest, 'targetId'>;
/** Cómo acaba un me gusta: con match, enviado, o la persona ya no está en Citas. */
export type LikeOutcome = 'match' | 'sent' | 'gone';

/** La persona se ha pausado, ha borrado el perfil o ya no se puede ver: repetirlo no sirve. */
const isGone = (error: unknown) => error instanceof ApiError && error.code === 'NOT_FOUND';

const HOUR_S = 3600;
/** Sin destacados (gastados en otro móvil) o sin me gusta de hoy; la de un límite, de minutos. */
const isSpent = (error: unknown) =>
  error instanceof ApiError && error.code === 'RATE_LIMITED' && error.retryAfter > HOUR_S;
const NO_SUPERLIKES = 'citas.superlikesNone';

/** Da like y dice cómo ha acabado. */
export async function sendLike(target: DatingProfile, choice: LikeChoice) {
  haptic.tap();
  try {
    const result = await citasApi.like({ targetId: target.accountId, ...choice });
    const outcome: LikeOutcome = result.match ? 'match' : 'sent';
    return { outcome, superlikesLeft: result.superlikesLeft };
  } catch (error) {
    if (isGone(error)) return { outcome: 'gone' as const, superlikesLeft: null };
    if (choice.superlike && isSpent(error)) throw new ActionError(NO_SUPERLIKES);
    if (isSpent(error)) throw new ActionError('citas.likesNone');
    // Lo que gustaba ya no está en el perfil: repetirlo no sirve, hay que elegir otra cosa.
    if (choice.item && error instanceof ApiError && error.code === 'VALIDATION_FAILED')
      throw new ActionError('citas.itemChanged');
    throw error;
  }
}

/** Descarta a una persona; si ya no está, es como si se hubiera hecho. */
export async function sendPass(target: DatingProfile) {
  await citasApi.pass({ targetId: target.accountId }).catch((error: unknown) => {
    if (!isGone(error)) throw error;
  });
}

/** Perfiles de Descubrir, uno tras otro: dar like o descartar lo quita (CIT-05 a CIT-07). */
export function useDiscover() {
  const { data, failed, reload } = useFocusedResource(citasApi.discover);
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  /** Los destacados que quedan tras el último like; vale hasta que llega otra tanda. */
  const [left, setLeft] = useState<{ of: Discover | null; count: number } | null>(null);
  /** La persona en pantalla: si la lista se recarga en otro orden, sigue siendo la misma. */
  const [shown, setShown] = useState<string | null>(null);

  useEffect(() => {
    shareApproxLocation()
      .then((shared) => (shared ? reload() : undefined))
      .catch(() => undefined);
  }, [reload]);

  const waiting = data?.cards.filter((c) => !answered.has(c.profile.accountId)) ?? [];
  const card = waiting.find((c) => c.profile.accountId === shown) ?? waiting[0] ?? null;
  if (card && card.profile.accountId !== shown) setShown(card.profile.accountId);

  // Vistas todas las de esta tanda, se pide la siguiente antes de decir que no hay más.
  const exhausted = !!data && data.cards.length > 0 && !card;
  const asked = useRef(false);
  const [refilling, setRefilling] = useState(false);
  useEffect(() => {
    if (!exhausted) asked.current = false;
    else if (!asked.current) {
      asked.current = true;
      setRefilling(true);
      void reload().finally(() => setRefilling(false));
    }
  }, [exhausted, reload]);
  const answer = (target: DatingProfile) =>
    setAnswered((ids) => new Set(ids).add(target.accountId));

  return {
    loaded: data !== null && !refilling && !(exhausted && (failed || !asked.current)),
    failed,
    reload,
    card,
    superlikesLeft: (left?.of === data ? left?.count : undefined) ?? data?.superlikesLeft ?? 0,
    async like(target: DatingProfile, choice: LikeChoice): Promise<LikeOutcome> {
      const { outcome, superlikesLeft } = await sendLike(target, choice).catch((error: unknown) => {
        if (error instanceof ActionError) {
          if (error.key === NO_SUPERLIKES) setLeft({ of: data, count: 0 });
          else void reload();
        }
        throw error;
      });
      if (superlikesLeft !== null) setLeft({ of: data, count: superlikesLeft });
      answer(target);
      return outcome;
    },
    /** Lo quita sin más (tras denunciarlo, el servidor ya lo ha apartado). */
    dismiss: answer,
    async pass(target: DatingProfile) {
      await sendPass(target);
      answer(target);
    },
  };
}
