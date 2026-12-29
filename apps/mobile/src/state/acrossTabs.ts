/** Renueva la sesión de una en una pestaña: en el móvil no hay otras. */
export const inRefreshTurn = <T>(run: () => Promise<T>): Promise<T> => run();

/** Avisa de lo que hacen con la sesión las demás pestañas del navegador. */
export function onOtherTab(_key: string, _changed: (raw: string | null) => void): void {}
