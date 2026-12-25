/** Un fallo que no viene del servidor y tiene su propia explicación (`key`, del catálogo de textos). */
export class ActionError extends Error {
  constructor(public readonly key: string) {
    super(key);
    this.name = 'ActionError';
  }
}
