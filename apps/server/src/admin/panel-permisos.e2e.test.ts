import { ROLE_PERMISSIONS, type StaffPermission, type StaffRole } from '@lumen/contracts';
import { enrollMember } from '@lumen/staff/testing';
import { buildOpenApi } from '../openapi';
import { citasAppHarness } from '../testing/citas-app';

const ID = '00000000-0000-7000-8000-000000000000';
/** Cada ruta del panel con el permiso que exige. */
const ROUTES: [StaffPermission, 'get' | 'post' | 'delete', string][] = [
  ['moderation', 'get', 'moderation/cases'],
  ['moderation', 'get', 'moderation/cases/resolved'],
  ['moderation', 'get', 'moderation/cases/numbered'],
  ['moderation', 'get', 'moderation/transparency'],
  ['moderation', 'get', `moderation/cases/${ID}`],
  ['moderation', 'get', `moderation/cases/${ID}/media/${ID}`],
  ['moderation', 'post', `moderation/cases/${ID}/content`],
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
  ['support', 'get', 'support/cases/numbered'],
  ['support', 'get', `support/cases/${ID}`],
  ['support', 'delete', `support/cases/${ID}`],
  ['support', 'post', `support/cases/${ID}/call`],
  ['support', 'post', `support/cases/${ID}/dating-removal/lift`],
  ['support', 'get', 'support/order-claims'],
  ['support', 'post', `support/order-claims/${ID}`],
  ['support', 'get', 'support/order-claims/denied'],
  ['support', 'post', `support/order-claims/${ID}/reopen`],
  ['support', 'get', 'support/shop-disputes'],
  ['support', 'post', `support/shop-disputes/${ID}`],
  ['support', 'get', 'support/shop-disputes/decided'],
  ['support', 'post', `support/shop-disputes/${ID}/reopen`],
  ['support', 'get', 'support/shop-orders'],
  ['support', 'get', `support/shop-orders/${ID}/photos/${ID}`],
  ['support', 'post', `support/shop-orders/${ID}/review`],
  ['audit', 'get', 'platform/audit'],
  ['staff', 'get', 'staff'],
  ['staff', 'post', 'invites'],
  ['staff', 'post', `invites/${ID}/approve`],
  ['staff', 'post', `invites/${ID}/cancel`],
  ['staff', 'post', `staff/${ID}/disable`],
  ['staff', 'post', `staff/${ID}/account`],
  ['platform', 'get', 'platform/status'],
  ['platform', 'post', 'platform/pillars/citas/pause'],
  ['platform', 'post', 'platform/pillars/banca/resume'],
];
/** Las que no piden un permiso: entrar, lo propio y lo que ve cualquier rol. */
const OPEN = [
  'post session/options',
  'post session',
  'get session',
  'delete session',
  'post enroll/options',
  'post enroll',
  'get keys',
  'post keys',
  'post keys/removal',
  'get platform/summary',
  'get platform/pillars',
  'get platform/usage',
  'get people/access',
  // Exige además un acceso a esa persona: sin él, 403 a todos (admin.e2e.test.ts).
  'get people/accounts/:id',
  'post people/accounts/:id/sessions/close',
  'post people/accounts/:id/recovery/stop',
  'post people/accounts/:id/funds/release',
  'post people/accounts/:id/verification/reset',
];

describe('permisos de cada rol en el panel (SEC-21)', () => {
  const { start, http, staff } = citasAppHarness();

  test('no hay ninguna ruta del panel sin decir quién puede usarla', () => {
    const generic = (path: string) =>
      path
        .replace(/\{[^}]+\}/g, ':id')
        .replaceAll(ID, ':id')
        .replace(/(pillars)\/\w+/, '$1/:id');
    const known = [...OPEN, ...ROUTES.map(([, method, path]) => `${method} ${generic(path)}`)];
    const routes = Object.entries(buildOpenApi().paths ?? {})
      .filter(([path]) => path.startsWith('/v1/admin/'))
      .flatMap(([path, item]) =>
        Object.keys(item).map((method) => `${method} ${generic(path.slice('/v1/admin/'.length))}`),
      );
    expect(routes.sort()).toEqual(known.sort());
  });

  test('una ruta responde FORBIDDEN justo a los roles sin su permiso', async () => {
    await start('', { moderation: true, support: true, banco: true });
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
