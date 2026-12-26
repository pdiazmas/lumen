type Reply = { status?: number; body?: unknown; headers?: Record<string, string> };

/**
 * Servidor falso: contesta a cada «MÉTODO ruta» (sin `/v1/`) con lo que se le diga; con una lista,
 * una respuesta por llamada y la última para las siguientes. Lo que no se espera da 404.
 */
export function mockApi(routes: Record<string, Reply | Reply[]>) {
  const calls: { route: string; body: unknown; headers: HeadersInit | undefined }[] = [];
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    const route = `${init?.method ?? 'GET'} ${url.split('/v1/')[1]!}`;
    calls.push({
      route,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
      headers: init?.headers,
    });
    const planned = routes[route];
    const reply = Array.isArray(planned)
      ? planned.length > 1
        ? planned.shift()!
        : planned[0]!
      : planned;
    const { status = 200, body, headers } = reply ?? failure(404, 'NOT_FOUND', 'No encontrado.');
    const answer = { ok: status < 400, status, headers: new Headers(headers) };
    return { ...answer, json: async () => body, blob: async () => body } as Response;
  }) as unknown as typeof fetch;
  return calls;
}

export const failure = (status: number, code: string, message: string): Reply => ({
  status,
  body: { error: { code, message } },
});

export const DONE: Reply = { status: 204 };
