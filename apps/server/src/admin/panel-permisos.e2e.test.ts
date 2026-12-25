import { ROLE_PERMISSIONS, type StaffPermission, type StaffRole } from '@lumen/contracts';
import { enrollMember } from '@lumen/staff/testing';
import { citasAppHarness } from '../testing/citas-app';

const ID = '00000000-0000-7000-8000-000000000000';
/** Cada ruta del panel con el permiso que exige. */
const ROUTES: [StaffPermission, 'get' | 'post', string][] = [
  ['moderation', 'get', 'moderation/cases'],
  ['moderation', 'get', `moderation/cases/${ID}`],
  ['moderation', 'post', `moderation/cases/${ID}/decision`],
  ['moderation', 'post', `moderation/cases/${ID}/reopen`],
  ['moderation', 'post', `moderation/cases/${ID}/proposal`],
  ['moderation', 'get', 'moderation/cases/closings'],
  ['moderation', 'get', 'moderation/appeals'],
  ['moderation', 'post', `moderation/appeals/${ID}`],
  ['users', 'get', 'people/accounts'],
  ['users', 'post', 'people/access'],
  ['access', 'post', `people/access/${ID}`],
  ['kyc', 'get', 'people/kyc'],
  ['kyc', 'post', `people/kyc/${ID}`],
  ['kyc', 'post', `people/kyc/${ID}/proposal`],
  ['support', 'get', 'support/cases'],
  ['support', 'get', 'support/cases/resolved'],
  ['support', 'post', `support/cases/${ID}/messages`],
  ['support', 'post', `support/cases/${ID}/resolve`],
  ['support', 'post', `support/cases/${ID}/reopen`],
  ['support', 'get', 'support/order-claims'],
  ['audit', 'get', 'platform/audit'],
  ['staff', 'get', 'staff'],
  ['staff', 'post', 'invites'],
  ['staff', 'post', `staff/${ID}/disable`],
  ['staff', 'post', `staff/${ID}/account`],
  ['platform', 'post', 'platform/pillars/citas/pause'],
  ['platform', 'post', 'platform/pillars/banca/resume'],
];

describe('permisos de cada rol en el panel (SEC-21)', () => {
  const { start, http, staff } = citasAppHarness();

  test('una ruta responde FORBIDDEN justo a los roles sin su permiso', async () => {
    await start('', { moderation: true, support: true });
    const boss = await enrollMember(staff(), await staff().keys.bootstrapInvite('Rosa F.'));
    const wrong: string[] = [];
    for (const role of Object.keys(ROLE_PERMISSIONS) as StaffRole[]) {
      const invite = await staff().keys.invite(boss.memberId, { name: `Rol ${role}`, role });
      const { token } = await enrollMember(staff(), invite);
      for (const [permission, method, path] of ROUTES) {
        const call = http()[method](`/v1/admin/${path}`);
        const res = await call
          .set({ Authorization: `Bearer ${token}` })
          .send(method === 'post' ? {} : undefined);
        const allowed = ROLE_PERMISSIONS[role].includes(permission);
        if ((res.status !== 403) !== allowed)
          wrong.push(`${role} ${method} ${path}: ${res.status}`);
      }
    }
    expect(wrong).toEqual([]);
  });
});
