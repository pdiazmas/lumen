import {
  APP_CONTRACT,
  APP_CONTRACT_HEADER,
  parseErrorResponse,
  parseResponse,
  type ErrorCode,
} from '@lumen/contracts';
import type { z } from 'zod';
import { create } from 'zustand';

/** Dirección del servidor. En el móvil por la red local, pon la IP de tu ordenador en EXPO_PUBLIC_API_URL. */
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';

export class ApiError extends Error {
  constructor(
    public readonly code: ErrorCode | 'NETWORK',
    message: string,
    public readonly status = 0,
    /** Segundos que pide esperar el servidor. */
    public readonly retryAfter = 0,
    /** Para que soporte encuentre el fallo en el registro. */
    public readonly reference = '',
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Un fallo que se pasa solo: sin red, o el servidor caído o reiniciándose. Reintentar tiene sentido. */
export const isPassing = (error: unknown) =>
  error instanceof ApiError && (error.code === 'NETWORK' || error.status >= 500);

/**
 * Hay red pero el servidor no ha contestado a tiempo. Para casi todo es lo mismo que no tener red;
 * solo cambia lo que se le dice a la persona (ESP9-05).
 */
export class NoAnswerError extends ApiError {
  constructor() {
    super('NETWORK', 'El servidor no contesta');
  }
}

/** El servidor ya no atiende a esta versión de la app: solo queda actualizarla. */
export const useOutdated = create(() => ({ outdated: false }));

export interface RequestOptions<T extends z.ZodType> {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Bytes en bruto (una foto) en lugar de JSON. */
  raw?: Blob;
  token?: string;
  /** Esquema de la respuesta. Sin él, se espera una respuesta vacía (204). */
  schema?: T;
  /** Otra espera que la de siempre, para lo que puede encontrarse el servidor arrancando. */
  timeoutMs?: number;
}

/** Lo que se espera una respuesta antes de darla por perdida: una red colgada no deja la app muda. */
const WRITE_TIMEOUT_MS = 25_000;
const TIMEOUT_MS: Record<string, number> = { GET: 15_000 };
/** El servidor se duerme sin uso y tarda hasta un minuto en arrancar (docs/ALOJAMIENTO.md). */
export const WAKE_TIMEOUT_MS = 75_000;
/** Subir o bajar un archivo tarda más con mala cobertura. */
const UPLOAD_TIMEOUT_MS = 120_000;

/**
 * `fetch` con límite de tiempo, también para leer el cuerpo con `read`: el del móvil contesta con
 * las cabeceras y una red que muere después dejaría la petición colgada para siempre. Sin red, si
 * no contesta a tiempo o si se corta a medias, es el mismo error: NETWORK.
 */
async function timedFetch<T>(
  url: string,
  timeoutMs: number,
  init: RequestInit,
  read: (response: Response) => Promise<T>,
): Promise<T> {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  // Abortar no basta: un cuerpo a medias puede no enterarse. La espera acaba igualmente.
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      abort.abort();
      reject(new NoAnswerError());
    }, timeoutMs);
  });
  const answer = async () => {
    const headers = { ...init.headers, [APP_CONTRACT_HEADER]: String(APP_CONTRACT) };
    const response = await fetch(url, { ...init, headers, signal: abort.signal });
    if (!response.ok) throw await toApiError(response);
    return read(response);
  };
  try {
    return await Promise.race([answer(), late]);
  } catch (error) {
    throw error instanceof ApiError ? error : new ApiError('NETWORK', 'Sin conexión');
  } finally {
    clearTimeout(timer);
  }
}

/** Una respuesta sin nada que leer (204), distinta de un `null` que sí ha mandado el servidor. */
const NO_BODY = Symbol('sin cuerpo');

/**
 * Lo que contesta el servidor, comprobado. Si esta versión no lo entiende, se dice: «inténtalo de
 * nuevo» haría repetir un envío que ya ha llegado (VER-03).
 */
function readAnswer<T extends z.ZodType>(schema: T, answer: unknown): z.infer<T> {
  try {
    return parseResponse(schema, answer);
  } catch {
    throw new ApiError('APP_OUTDATED', 'Respuesta que esta versión no entiende');
  }
}

/** Petición JSON al servidor. Valida la respuesta con su esquema: nunca confía en lo que llega. */
export async function request<T extends z.ZodType = z.ZodVoid>(
  path: string,
  { method = 'GET', body, raw, token, schema, timeoutMs }: RequestOptions<T> = {},
): Promise<z.infer<T>> {
  const contentType = raw
    ? 'application/octet-stream'
    : body === undefined
      ? undefined
      : 'application/json';
  const answer = await timedFetch(
    `${API_URL}${path}`,
    timeoutMs ?? (raw ? UPLOAD_TIMEOUT_MS : (TIMEOUT_MS[method] ?? WRITE_TIMEOUT_MS)),
    {
      method,
      headers: {
        Accept: 'application/json',
        ...(contentType ? { 'Content-Type': contentType } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    },
    async (response) =>
      schema && response.status !== 204 ? ((await response.json()) as unknown) : NO_BODY,
  );
  return answer === NO_BODY ? (undefined as z.infer<T>) : readAnswer(schema!, answer);
}

/** Lo que tarda como mucho un archivo grande con mala cobertura (unos 100 KB por segundo). */
const bodySize = (body: Uint8Array | Blob) => (body instanceof Blob ? body.size : body.length);
const transferMs = (bytes: number) => Math.max(UPLOAD_TIMEOUT_MS, bytes / 100);

/**
 * Bytes en bruto (copia cifrada, adjuntos en la web): ni se interpretan ni se validan aquí, ya van
 * cifrados. Más de `maxBytes` no se llega a bajar.
 */
export async function requestBytes(
  path: string,
  {
    method = 'GET',
    body,
    token,
    maxBytes = Infinity,
  }: { method?: 'GET' | 'PUT'; body?: Uint8Array | Blob; token: string; maxBytes?: number },
): Promise<Uint8Array> {
  return timedFetch(
    `${API_URL}${path}`,
    transferMs(body ? bodySize(body) : Number.isFinite(maxBytes) ? maxBytes : 0),
    {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/octet-stream' } : {}),
      },
      body: body as BodyInit | undefined,
    },
    async (response) => {
      if (Number(response.headers?.get('Content-Length')) > maxBytes)
        throw new ApiError('PAYLOAD_TOO_LARGE', 'Llega más de lo anunciado');
      return new Uint8Array(await response.arrayBuffer());
    },
  );
}

async function toApiError(response: Response): Promise<ApiError> {
  const body: unknown = await response.json().catch(() => null);
  const { code, message, requestId } = parseErrorResponse(body, response.status);
  if (code === 'APP_OUTDATED') useOutdated.setState({ outdated: true });
  const retryAfter = Number(response.headers?.get('Retry-After')) || 0;
  return new ApiError(code, message, response.status, retryAfter, requestId?.slice(0, 8));
}
