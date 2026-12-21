type Reply = { status?: number; body?: unknown };

/** Servidor falso: cada llamada a fetch toma la siguiente respuesta y queda registrada. */
export function mockApi(...replies: Reply[]) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  global.fetch = jest.fn(async (url: string, init?: RequestInit) => {
    calls.push({
      url,
      method: init?.method ?? 'GET',
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const { status = 200, body } = replies.shift() ?? { status: 204 };
    return {
      ok: status < 400,
      status,
      json: async () => body,
    } as Response;
  }) as unknown as typeof fetch;
  return calls;
}
