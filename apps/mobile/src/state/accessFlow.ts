import type { Destination, OtpStartRequest } from '@lumen/contracts';
import { create } from 'zustand';

/** Datos de paso entre las pantallas de acceso. Nunca guarda el código ni contraseñas. */
interface AccessFlow {
  /** Lo último que se escribió, para no repetirlo al volver o al pasar de entrar a crear cuenta. */
  contact: Destination | null;
  /** @usuario de la cuenta que se quiere recuperar. */
  username: string;
  setUsername: (username: string) => void;
  /** Petición que pidió el código: reenviarlo tras un alta debe llevar también los Términos. */
  request: OtpStartRequest | null;
  /** El último código pedido, haya contestado ya el servidor o no. */
  asking: OtpStartRequest | null;
  challengeId: string | null;
  resendAfterSeconds: number;
  pending: { id: string; hint: string | null; username: string | null } | null;
  setChallenge: (request: OtpStartRequest, challengeId: string, resendAfterSeconds: number) => void;
  setPending: (pending: AccessFlow['pending']) => void;
  reset: () => void;
}

const initial = {
  contact: null,
  username: '',
  request: null,
  asking: null,
  challengeId: null,
  resendAfterSeconds: 0,
  pending: null,
};

export const useAccessFlow = create<AccessFlow>((set) => ({
  ...initial,
  setChallenge: (request, challengeId, resendAfterSeconds) =>
    set({ contact: request.contact, request, challengeId, resendAfterSeconds }),
  setUsername: (username) => set({ username }),
  setPending: (pending) => set({ pending }),
  reset: () => set(initial),
}));
