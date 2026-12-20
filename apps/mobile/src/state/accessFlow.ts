import type { Destination } from '@lumen/contracts';
import { create } from 'zustand';

/** Datos de paso entre las pantallas de acceso. Nunca guarda el código ni contraseñas. */
interface AccessFlow {
  contact: Destination | null;
  challengeId: string | null;
  resendAfterSeconds: number;
  pending: { id: string; hint: string | null } | null;
  setChallenge: (contact: Destination, challengeId: string, resendAfterSeconds: number) => void;
  setPending: (pending: AccessFlow['pending']) => void;
  reset: () => void;
}

const initial = { contact: null, challengeId: null, resendAfterSeconds: 0, pending: null };

export const useAccessFlow = create<AccessFlow>((set) => ({
  ...initial,
  setChallenge: (contact, challengeId, resendAfterSeconds) =>
    set({ contact, challengeId, resendAfterSeconds }),
  setPending: (pending) => set({ pending }),
  reset: () => set(initial),
}));
