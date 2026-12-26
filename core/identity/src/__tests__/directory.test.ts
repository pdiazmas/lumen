import { DEVICE, signUp } from '../testing';
import { freshIdentity } from './env';
import { assertDisplayName } from '../usernames';

const env = freshIdentity();

async function user(username: string, phone: string, displayName = username) {
  const { account, tokens } = await signUp(env, DEVICE, phone);
  await env.identity.usernames.set(account.id, { username, displayName });
  return { id: account.id, tokens };
}

/** Congelar pide tener con qué reactivar: una contraseña de dos pasos. */
async function freeze({ id, tokens }: Awaited<ReturnType<typeof user>>) {
  await env.identity.secondFactor.enable(id, { password: 'castillo-gardeny-1' });
  await env.identity.emergency.freeze(
    (await env.identity.sessions.authenticate(tokens.accessToken))!,
  );
}

describe('directorio de personas (NUC-02)', () => {
  test('busca por el principio del @usuario, sin uno mismo, congeladas ni bloqueos', async () => {
    const marta = await user('marta', '+34600000001');
    const laia = await user('laia.giro', '+34600000002');
    const lais = await user('laia_s', '+34600000003');
    await user('lainez', '+34600000004');
    const names = async (q: string) =>
      (await env.identity.directory.search(marta.id, q)).map((p) => p.username);

    expect(await names('@laia')).toEqual(['laia.giro', 'laia_s']);
    expect(await names('mar')).toEqual([]);
    expect(await names('lai_')).toEqual([]);

    await env.identity.blocks.block(lais.id, marta.id);
    expect(await names('laia')).toEqual(['laia.giro']);
    await freeze(laia);
    expect(await names('laia')).toEqual([]);
    expect(await env.identity.directory.isActive(laia.id)).toBe(false);
    expect(await env.identity.directory.isActive(marta.id)).toBe(true);
  });

  test('con muchos homónimos, quien se llama justo así sale el primero (R7-01)', async () => {
    const marta = await user('marta', '+34600000001');
    await user('quirze', '+34600000002');
    await user('quirze_b', '+34600000003');
    await user('ada', '+34600000004', 'Quirze Vila');
    const found = await env.identity.directory.search(marta.id, 'Quirze');
    expect(found.map((p) => p.username)).toEqual(['quirze', 'quirze_b', 'ada']);
  });

  test('busca también por el nombre visible, sin distinguir mayúsculas ni tildes; con @ solo por usuario', async () => {
    const marta = await user('marta', '+34600000001');
    await user('agente_pol', '+34600000002', 'Pol Vidal');
    await user('laia_g', '+34600000003', 'Laia Giró');
    const names = async (q: string) =>
      (await env.identity.directory.search(marta.id, q)).map((p) => p.username);

    expect(await names('pol')).toEqual(['agente_pol']);
    expect(await names('VIDAL')).toEqual(['agente_pol']);
    for (const q of ['giro', 'GIRÓ']) expect(await names(q)).toEqual(['laia_g']);
    expect(await names('Agente')).toEqual(['agente_pol']);
    expect(await names('@pol')).toEqual([]);
    // Nombre y apellido, aunque en medio haya otro sin escribir.
    await user('pol_c', '+34600000004', 'Pol Casanovas i Fontanals d’Alòs');
    expect(await names('pol fontanals')).toEqual(['pol_c']);
    expect(await names("pol d'alos")).toEqual(['pol_c']);
    expect(await names('pol segarra')).toEqual([]);
  });

  test('encuentra cuentas activas por teléfono, para ocultarse de contactos (CIT-36)', async () => {
    await user('marta', '+34600000001');
    const laia = await user('laia', '+34600000002');
    expect(await env.identity.directory.byPhones(['+34600000002', '+34699999999'])).toEqual([
      laia.id,
    ]);
    await freeze(laia);
    expect(await env.identity.directory.byPhones(['+34600000002'])).toEqual([]);
    expect(await env.identity.directory.byPhones([])).toEqual([]);
  });

  test('las sesiones abiertas se listan para la mensajería', async () => {
    const marta = await user('marta', '+34600000001');
    const principal = (await env.identity.sessions.authenticate(marta.tokens.accessToken))!;
    expect(await env.identity.sessions.openIds(marta.id)).toEqual([principal.sessionId]);
    await env.identity.sessions.closeAll(marta.id);
    expect(await env.identity.sessions.openIds(marta.id)).toEqual([]);
  });

  test('el perfil social busca por @usuario exacto y cambia el nombre visible', async () => {
    const marta = await user('marta', '+34600000001');
    expect(await env.identity.directory.byUsername('marta')).toMatchObject({ accountId: marta.id });
    expect(await env.identity.directory.byUsername('mart')).toBeNull();
    await env.identity.usernames.setDisplayName(marta.id, 'Marta Soler');
    expect(await env.identity.directory.profile(marta.id)).toMatchObject({
      displayName: 'Marta Soler',
    });
  });
});

describe('nombre visible reservado (SEG-41)', () => {
  test.each(['Soporte LUMEN', 'LUMEN', 'Equipo de LUMEN ✔', 'L U M E N', 'Lúmen oficial', 'Admin'])(
    '«%s» no se puede poner',
    (name) => expect(() => assertDisplayName(name)).toThrow(),
  );

  test.each(['Marta Soler', 'Lluís Menéndez', 'Illumenia', 'Paz', null])('«%s» sí', (name) =>
    expect(() => assertDisplayName(name)).not.toThrow(),
  );
});
