import { renderRouter as renderWithFakeTimers } from 'expo-router/testing-library';

export * from 'expo-router/testing-library';

/**
 * `renderRouter` de Expo deja puestos los temporizadores simulados de Jest. Con ellos, un `waitFor`
 * que espera trabajo real (la base del chat, la red simulada) puede quedarse colgado dentro de un
 * `act` y dejar la prueba siguiente sin ver los cambios de estado. Aquí las pantallas se prueban
 * con el reloj de verdad; la prueba que necesite simularlo lo pide ella.
 */
export const renderRouter: typeof renderWithFakeTimers = async (...args) => {
  const rendered = await renderWithFakeTimers(...args);
  jest.useRealTimers();
  return rendered;
};
