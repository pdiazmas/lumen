import { ApiError } from './client';

/** Quitar lo que ya no está (se hizo en otro dispositivo, o se perdió la respuesta) no es un fallo. */
export const unlessGone = (removal: Promise<unknown>) =>
  removal.catch((error: unknown) => {
    if (!(error instanceof ApiError) || error.code !== 'NOT_FOUND') throw error;
  });
