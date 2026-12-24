describe('Números aleatorios seguros en Hermes', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  afterEach(() => {
    if (original) Object.defineProperty(globalThis, 'crypto', original);
  });

  test('sin crypto.getRandomValues, se toma el generador del sistema (expo-crypto)', () => {
    Object.defineProperty(globalThis, 'crypto', { value: {}, configurable: true });
    let system: unknown;
    jest.isolateModules(() => {
      system = (require('expo-crypto') as typeof import('expo-crypto')).getRandomValues;
      require('@/shell/secureRandom');
    });
    expect(globalThis.crypto.getRandomValues).toBe(system);
  });

  test('si ya existe (web, Node), no se toca', () => {
    const native = globalThis.crypto.getRandomValues;
    jest.isolateModules(() => require('@/shell/secureRandom'));
    expect(globalThis.crypto.getRandomValues).toBe(native);
  });
});
