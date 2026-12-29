import { Logger } from '@nestjs/common';

/** Lo que contesta un proveedor externo en las pruebas, sin salir a internet, y lo que se registra. */
export function mockProvider() {
  const fetchMock = jest.spyOn(globalThis, 'fetch');
  const logged = jest.spyOn(Logger.prototype, 'error').mockImplementation();
  beforeEach(() => {
    fetchMock.mockReset();
    logged.mockReset();
  });
  afterAll(() => {
    fetchMock.mockRestore();
    logged.mockRestore();
  });
  const answers = (body: unknown, status = 200) =>
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
  return { fetchMock, logged, answers };
}
