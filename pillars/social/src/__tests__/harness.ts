import { setupSocialWithPeople } from '../testing';

export const HOUR = 3600_000;

/** Social nuevo en cada prueba, con las cuentas de PEOPLE, y un reloj que se puede adelantar. */
export function socialHarness() {
  let env: Awaited<ReturnType<typeof setupSocialWithPeople>>;
  beforeEach(async () => {
    env = await setupSocialWithPeople();
  });
  afterEach(() => env.close());
  return {
    env: () => env,
    social: () => env.social,
    later: (ms: number) => {
      env.clock.offsetMs += ms;
    },
  };
}
