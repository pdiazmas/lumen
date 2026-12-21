import { ErrorResponseSchema, type ErrorCode } from '@lumen/contracts';
import type { z } from 'zod';

/** Dirección del servidor. En el móvil por la red local, pon la IP de tu ordenador en EXPO_PUBLIC_API_URL. */
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000';

export class ApiError extends Error {
  constructor(
    public readonly code: ErrorCode | 'NETWORK',
    message: string,
    public readonly status = 0,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface RequestOptions<T extends z.ZodType> {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Bytes en bruto (una foto) en lugar de JSON. */
  raw?: Blob;
  token?: string;
  /** Esquema de la respuesta. Sin él, se espera una respuesta vacía (204). */
  schema?: T;
}

/** Petición JSON al servidor. Valida la respuesta con su esquema: nunca confía en lo que llega. */
export async function request<T extends z.ZodType = z.ZodVoid>(
  path: string,
  { method = 'GET', body, raw, token, schema }: RequestOptions<T> = {},
): Promise<z.infer<T>> {
  const contentType = raw
    ? 'application/octet-stream'
    : body === undefined
      ? undefined
      : 'application/json';
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(contentType ? { 'Content-Type': contentType } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  }).catch(() => {
    throw new ApiError('NETWORK', 'Sin conexión');
  });
  if (!response.ok) throw await toApiError(response);
  if (!schema || response.status === 204) return undefined as z.infer<T>;
  return schema.parse(await response.json());
}

/** Bytes en bruto (copia cifrada): ni se interpretan ni se validan aquí, ya van cifrados. */
export async function requestBytes(
  path: string,
  { method = 'GET', body, token }: { method?: 'GET' | 'PUT'; body?: Uint8Array; token: string },
): Promise<Uint8Array> {
  const response = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { 'Content-Type': 'application/octet-stream' } : {}),
    },
    body: body as BodyInit | undefined,
  }).catch(() => {
    throw new ApiError('NETWORK', 'Sin conexión');
  });
  if (!response.ok) throw await toApiError(response);
  return new Uint8Array(await response.arrayBuffer());
}

async function toApiError(response: Response): Promise<ApiError> {
  const parsed = ErrorResponseSchema.safeParse(await response.json().catch(() => null));
  return parsed.success
    ? new ApiError(parsed.data.error.code, parsed.data.error.message, response.status)
    : new ApiError('INTERNAL', 'Algo ha ido mal. Inténtalo de nuevo.', response.status);
}
