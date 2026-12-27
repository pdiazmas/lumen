import { ApiError } from './client';

const except = (code: ApiError['code']) => (action: Promise<unknown>) =>
  action.catch((error: unknown) => {
    if (!(error instanceof ApiError) || error.code !== code) throw error;
  });

/** Quitar lo que ya no está (se hizo en otro dispositivo, o se perdió la respuesta) no es un fallo. */
export const unlessGone = except('NOT_FOUND');

/** Contestar lo que ya estaba contestado, o fuera de plazo, tampoco: al recargar se ve cómo quedó. */
export const unlessSettled = except('CONFLICT');
