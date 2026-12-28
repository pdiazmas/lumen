import type { citasAppHarness } from '@lumen/server/testing';

type Harness = ReturnType<typeof citasAppHarness>;
export type Auth = Record<string, string>;

/** Clave de idempotencia distinta por operación del recorrido. */
export const key = (n: number) => `01900000-0000-7000-8000-0000000007${String(n).padStart(2, '0')}`;

/** Lo que comparten los recorridos con dinero: personas verificadas con cuenta de Banco y saldo. */
export function bank({ http, user, verify }: Pick<Harness, 'http' | 'user' | 'verify'>) {
  let operations = 0;
  const nextKey = () => key(++operations);
  return {
    nextKey,
    /** Alta, identidad verificada, cuenta abierta y, si se pide, una recarga con tarjeta. */
    async client(username: string, cents = 0) {
      const person = await user(username);
      await verify(person.auth);
      await http()
        .post('/v1/banco/account')
        .set(person.auth)
        .send({ address: 'Carrer Major 1, Lleida', employment: 'empleado', acceptTerms: true })
        .expect(201);
      if (cents) {
        await http()
          .post('/v1/banco/topups')
          .set(person.auth)
          .send({ amountCents: cents, source: 'tarjeta', idempotencyKey: nextKey() })
          .expect(201);
      }
      return person;
    },
    async balance(auth: Auth): Promise<number> {
      return (await http().get('/v1/banco/account').set(auth).expect(200)).body.account
        .balanceCents;
    },
    /** Paga la petición de dinero pendiente más reciente. */
    async payLatestRequest(auth: Auth) {
      const asked = await http().get('/v1/banco/requests').set(auth).expect(200);
      await http()
        .post(`/v1/banco/requests/${asked.body.requests[0].id}/pay`)
        .set(auth)
        .send({ idempotencyKey: nextKey() })
        .expect(201);
    },
  };
}

export const thisMonth = () => new Date().toISOString().slice(0, 7);
