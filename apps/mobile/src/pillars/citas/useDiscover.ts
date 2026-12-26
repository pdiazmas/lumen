import type { DatingProfile, LikeRequest } from '@lumen/contracts';
import { useEffect, useRef, useState } from 'react';
import { useFocusedResource } from '@/api/useFocusedResource';
import { haptic } from '@/shell/haptics';
import { citasApi } from './api';
import { shareApproxLocation } from './location';

export type LikeChoice = Omit<LikeRequest, 'targetId'>;

/** Perfiles de Descubrir, uno tras otro: dar like o pasar lo quita; el like dice si hay match (CIT-05 a CIT-07). */
export function useDiscover() {
  const { data, failed, reload } = useFocusedResource(citasApi.discover);
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const [superlikesLeft, setSuperlikesLeft] = useState<number | null>(null);

  useEffect(() => {
    shareApproxLocation()
      .then((shared) => (shared ? reload() : undefined))
      .catch(() => undefined);
  }, [reload]);

  const card = data?.cards.find((c) => !answered.has(c.profile.accountId)) ?? null;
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
    superlikesLeft: superlikesLeft ?? data?.superlikesLeft ?? 0,
    /** Devuelve si hay match. */
    async like(target: DatingProfile, choice: LikeChoice): Promise<boolean> {
      haptic.tap();
      const result = await citasApi.like({ targetId: target.accountId, ...choice });
      setSuperlikesLeft(result.superlikesLeft);
      answer(target);
      return result.match;
    },
    /** Lo quita sin más (tras denunciarlo, el servidor ya lo ha apartado). */
    dismiss: answer,
    async pass(target: DatingProfile) {
      await citasApi.pass({ targetId: target.accountId });
      answer(target);
    },
  };
}
