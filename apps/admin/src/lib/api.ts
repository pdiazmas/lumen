import type { ErrorCode, ErrorResponse } from '@lumen/contracts';
import type { z } from 'zod';
import { activity, signInPath, staffToken } from './session';

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:3000';

/** Error del servidor, con el mensaje que manda para enseñarlo tal cual. */
export class ApiError extends Error {
  constructor(
    readonly code: ErrorCode | 'NETWORK',
    message: string,
  ) {
    super(message);
  }
}

/** Lo que se espera al servidor antes de darlo por perdido: los envíos lentos acaban mucho antes. */
const TIMEOUT_MS = 20_000;
const TOO_SLOW =
  'El servidor tarda demasiado. Comprueba si se ha guardado antes de volver a intentarlo.';
/** Con un límite por hora, repetir enseguida no sirve de nada: se dice cuánto falta. */
const waitFor = (response: Response) => {
  const minutes = Math.ceil(Number(response.headers?.get('Retry-After')) / 60);
  return minutes > 1 ? ` Vuelve a probar dentro de ${minutes} minutos.` : '';
};
/** Un fallo nuestro se busca en el registro por el número de la petición. */
const reference = (error?: ErrorResponse['error']) =>
  error?.code === 'INTERNAL' && error.requestId ? ` Código: ${error.requestId.slice(0, 8)}.` : '';
const UNREACHABLE = 'No hay conexión con el servidor. Inténtalo de nuevo.';
const UNEXPECTED = 'El servidor no ha contestado bien. Inténtalo de nuevo.';

export const errorMessage = (error: unknown) =>
  error instanceof ApiError ? error.message : UNEXPECTED;

type Method = 'GET' | 'POST' | 'DELETE';

/** Llamada pública al servidor; falla con `ApiError` si no hay red o la respuesta no es buena. */
export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/v1/${path}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...init,
    });
  } catch (error) {
    const slow = error instanceof DOMException && error.name === 'TimeoutError';
    throw new ApiError('NETWORK', slow ? TOO_SLOW : UNREACHABLE);
  }
  if (!response.ok) {
    const { error } = (await response.json().catch(() => ({}))) as Partial<ErrorResponse>;
    throw new ApiError(
      error?.code ?? 'INTERNAL',
      (error?.message ?? UNEXPECTED) + waitFor(response) + reference(error),
    );
  }
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
}

/** Llamada con la sesión del personal. Si ha caducado, pide entrar y después vuelve a esta página. */
export async function api<T = void>(method: Method, path: string, body?: unknown): Promise<T> {
  const token = staffToken.get();
  try {
    const answer = await request<T>(`admin/${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'omit',
    });
    activity.at = Date.now();
    return answer;
  } catch (error) {
    if (token && error instanceof ApiError && error.code === 'UNAUTHENTICATED') {
      staffToken.expire();
      window.location.assign(signInPath({ motivo: 'caducada' }));
    }
    throw error;
  }
}

/** Valida en el navegador lo mismo que valida el servidor antes de enviar un formulario. */
export const isValid = (schema: z.ZodType, value: unknown) => schema.safeParse(value).success;
