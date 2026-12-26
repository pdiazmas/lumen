import {
  PANEL_CONTRACT,
  PANEL_CONTRACT_HEADER,
  type ErrorCode,
  type ErrorResponse,
} from '@lumen/contracts';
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

/** Lo que se espera a un envío antes de darlo por perdido: los lentos acaban mucho antes. */
const TIMEOUT_MS = 20_000;
/** Lo que se espera a una lectura: el servidor gratuito tarda un minuto en despertar (DOR-09). */
const WAKING_MS = 90_000;
const SLOW = 'El servidor tarda demasiado.';
const TOO_SLOW = {
  reading: `${SLOW} Inténtalo de nuevo.`,
  sending: `${SLOW} Comprueba si se ha guardado antes de volver a intentarlo.`,
};
const OUTDATED =
  'El panel y el servidor son de versiones distintas. Recarga la página; si sigue igual, hay que poner la misma versión en los dos.';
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

/**
 * Llamada pública al servidor; falla con `ApiError` si no hay red o la respuesta no es buena.
 * `reading`: no cambia nada, así que se le da tiempo a despertar y se puede repetir.
 */
export async function request<T>(
  path: string,
  init?: RequestInit,
  reading = (init?.method ?? 'GET') === 'GET',
  read: (response: Response) => Promise<unknown> = (response) => response.json(),
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/v1/${path}`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(reading ? WAKING_MS : TIMEOUT_MS),
      ...init,
    });
  } catch (error) {
    const slow = error instanceof DOMException && error.name === 'TimeoutError';
    throw new ApiError('NETWORK', slow ? TOO_SLOW[reading ? 'reading' : 'sending'] : UNREACHABLE);
  }
  if (!response.ok) {
    const { error } = (await response.json().catch(() => ({}))) as Partial<ErrorResponse>;
    if (error?.code === 'APP_OUTDATED') throw new ApiError(error.code, OUTDATED);
    throw new ApiError(
      error?.code ?? 'INTERNAL',
      (error?.message ?? UNEXPECTED) + waitFor(response) + reference(error),
    );
  }
  return response.status === 204 ? (undefined as T) : ((await read(response)) as T);
}

/** Llamada con la sesión del personal. Si ha caducado, pide entrar y después vuelve a esta página. */
export async function api<T = void>(
  method: Method,
  path: string,
  body?: unknown,
  reading?: boolean,
  read?: (response: Response) => Promise<unknown>,
): Promise<T> {
  const token = staffToken.get();
  try {
    const init: RequestInit = {
      method,
      headers: {
        [PANEL_CONTRACT_HEADER]: String(PANEL_CONTRACT),
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'omit',
    };
    const answer = await request<T>(`admin/${path}`, init, reading, read);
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

/** Una foto o un vídeo del servidor: van con la sesión, así que no vale con poner su dirección. */
export const file = (path: string) =>
  api<Blob>('GET', path, undefined, true, (response) => response.blob());
