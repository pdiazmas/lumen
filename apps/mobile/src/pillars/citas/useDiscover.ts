import type { DatingProfile, LikeRequest } from '@lumen/contracts';
import { useEffect, useState } from 'react';
import { useFocusedResource } from '@/api/useFocusedResource';
import { citasApi } from './api';
import { shareApproxLocation } from './location';

export type LikeChoice = Omit<LikeRequest, 'targetId'>;

/** Perfiles de Descubrir, uno tras otro: dar like o pasar lo quita y avisa si hay match (CIT-05 a CIT-07). */
export function useDiscover() {
  const { data, failed, reload } = useFocusedResource(citasApi.discover);
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const [superlikesLeft, setSuperlikesLeft] = useState<number | null>(null);
  const [match, setMatch] = useState<DatingProfile | null>(null);

  useEffect(() => {
    shareApproxLocation()
      .then((shared) => (shared ? reload() : undefined))
      .catch(() => undefined);
  }, [reload]);

  const card = data?.cards.find((c) => !answered.has(c.profile.accountId)) ?? null;
  const answer = (target: DatingProfile, matched: boolean) => {
    setMatch(matched ? target : null);
    setAnswered((ids) => new Set(ids).add(target.accountId));
  };

  return {
    loaded: data !== null,
    failed,
    card,
    match,
    superlikesLeft: superlikesLeft ?? data?.superlikesLeft ?? 0,
    async like(target: DatingProfile, choice: LikeChoice) {
      const result = await citasApi.like({ targetId: target.accountId, ...choice });
      setSuperlikesLeft(result.superlikesLeft);
      answer(target, result.match);
    },
    async pass(target: DatingProfile) {
      await citasApi.pass({ targetId: target.accountId });
      answer(target, false);
    },
  };
}
