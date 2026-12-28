/** Lo que guarda el navegador: aguanta una recarga y no se comparte con una pestaña duplicada (D-278). */
const kept = new Map<string, string>();
const storage = {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, value: string) => void kept.set(key, value),
  removeItem: (key: string) => void kept.delete(key),
  clear: () => kept.clear(),
};
/** Los turnos que tienen otras pestañas abiertas. */
const taken = new Set<string>();
const locks = {
  request: (name: string, _options: unknown, run: () => Promise<never>) =>
    taken.has(name) ? Promise.reject(new Error('TimeoutError')) : run(),
};

/** Abre la página: el módulo empieza de cero, como al cargar o recargar. */
async function openPage() {
  jest.resetModules();
  const { tabStorage } = require('@/state/tabStorage') as typeof import('@/state/tabStorage');
  return tabStorage();
}

beforeEach(() => {
  kept.clear();
  taken.clear();
  Object.assign(globalThis, { sessionStorage: storage });
  Object.defineProperty(globalThis, 'navigator', { value: { locks }, configurable: true });
  AbortSignal.timeout ??= () => new AbortController().signal;
});

test('lo guardado sigue ahí al recargar', async () => {
  (await openPage()).setItem('lumen.session', 'tokens');
  expect((await openPage()).getItem('lumen.session')).toBe('tokens');
});

test('una pestaña duplicada empieza vacía y con su propio número', async () => {
  (await openPage()).setItem('lumen.session', 'tokens');
  const original = kept.get('lumen.tab');
  taken.add(`lumen.tab.${original}`);
  expect((await openPage()).getItem('lumen.session')).toBeNull();
  expect(kept.get('lumen.tab')).not.toBe(original);
});

test('sin turnos entre pestañas (navegador antiguo) guarda igualmente', async () => {
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
  (await openPage()).setItem('lumen.session', 'tokens');
  expect(kept.get('lumen.session')).toBe('tokens');
});
