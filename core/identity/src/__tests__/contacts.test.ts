import { LumenError, type Destination } from '@lumen/contracts';
import { DEVICE, PHONE, signUp } from '../testing';
import { freshIdentity, sessionOf } from './env';

const env = freshIdentity();

const EMAIL = { channel: 'email', destination: 'marta@example.com' } as const;
const OTHER_PHONE = { channel: 'phone', destination: '+34600000055' } as const;

async function add(accountId: string, contact: Destination) {
  const { challengeId } = await env.identity.contacts.start(contact);
  await env.identity.contacts.verify(
    await sessionOf(env, accountId),
    challengeId,
    env.sender.lastCode(),
  );
}
const notices = () => env.sender.sent.filter((m) => m.template === 'contact_removed');

describe('correo y teléfono de la cuenta', () => {
  test('un contacto comprobado se añade y sirve para entrar en la misma cuenta', async () => {
    const { account } = await signUp(env);
    await add(account.id, EMAIL);
    expect(await env.identity.contacts.list(account.id)).toEqual(
      expect.arrayContaining([PHONE, EMAIL]),
    );
    const { challengeId } = await env.identity.otp.start({ contact: EMAIL });
    const code = env.sender.lastCode();
    expect(
      await env.identity.access.verifyCode({ challengeId, code, device: DEVICE }),
    ).toMatchObject({ created: false, account: { id: account.id } });
    expect(notices()).toEqual([]);
  });

  test('uno nuevo de la misma clase sustituye al anterior y se le avisa', async () => {
    const { account } = await signUp(env);
    await add(account.id, OTHER_PHONE);
    expect(await env.identity.contacts.list(account.id)).toEqual([OTHER_PHONE]);
    expect(notices()).toMatchObject([{ address: PHONE.destination }]);
    // El de antes queda libre: ya no abre esta cuenta.
    const { challengeId } = await env.identity.otp.start({ contact: PHONE });
    const code = env.sender.lastCode();
    await expect(
      env.identity.access.verifyCode({ challengeId, code, device: DEVICE }),
    ).rejects.toMatchObject({ code: 'ACCOUNT_NOT_FOUND' });
  });

  test('el contacto de otra cuenta no se puede quedar y el propio no se pierde', async () => {
    const marta = await signUp(env);
    await signUp(env, DEVICE, OTHER_PHONE.destination);
    await expect(add(marta.account.id, OTHER_PHONE)).rejects.toMatchObject({ code: 'CONFLICT' });
    expect(await env.identity.contacts.list(marta.account.id)).toEqual([PHONE]);
  });

  test('un código pedido para entrar no añade un contacto', async () => {
    const { account } = await signUp(env);
    const { challengeId } = await env.identity.otp.start({ contact: EMAIL });
    await expect(
      env.identity.contacts.verify(
        await sessionOf(env, account.id),
        challengeId,
        env.sender.lastCode(),
      ),
    ).rejects.toBeInstanceOf(LumenError);
    expect(await env.identity.contacts.list(account.id)).toEqual([PHONE]);
  });

  test('las huellas incluyen el contacto quitado hace poco: con él también se vuelve', async () => {
    const { account } = await signUp(env);
    const { contacts, directory } = env.identity;
    await add(account.id, EMAIL);
    const digests = async () =>
      (await directory.contactDigests([account.id])).get(account.id)?.toSorted();
    const both = await digests();
    expect(both).toHaveLength(2);
    await contacts.remove(await sessionOf(env, account.id), 'phone');
    expect(await digests()).toEqual(both);
    // Pero el quitado ya no es de nadie.
    const owners = await directory.accountsByDigests(both!);
    expect([...owners.values()]).toEqual([account.id]);
  });

  test('siempre queda uno, también quitando los dos a la vez', async () => {
    const { account } = await signUp(env);
    const { contacts } = env.identity;
    const me = await sessionOf(env, account.id);
    await expect(contacts.remove(me, 'phone')).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(contacts.remove(me, 'email')).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await add(account.id, EMAIL);
    await Promise.allSettled([contacts.remove(me, 'phone'), contacts.remove(me, 'email')]);
    expect(await contacts.list(account.id)).toHaveLength(1);
    expect(notices()).toHaveLength(1);
  });
});
