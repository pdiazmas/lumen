import { MODE_DEFAULTS, MODES, type ModeSettings } from '@lumen/contracts';
import { rememberModes, withModeSettings } from '@/messaging/modeRules';
import { pillarChatRules } from '@/pillars/chatRules';
import { mockServer, signedIn } from '@/testing/router';

const [LAIA, JORDI] = [2, 3].map((n) => `01900000-0000-7000-8000-00000000000${n}`) as [
  string,
  string,
];
const profile = (accountId: string, username: string) => ({
  profiles: [{ accountId, username, displayName: null, verified: false }],
});
const social = (accountId: string, username: string, followsYou: boolean) => ({
  accountId,
  username,
  displayName: null,
  verified: false,
  bio: '',
  link: null,
  photo: null,
  private: false,
  showVerified: true,
  aiAccount: false,
  counts: { posts: 0, followers: 0, following: 0 },
  relation: { following: 'none', followsYou },
  mutuals: { names: [], others: 0 },
  locked: false,
  own: false,
});

/** ¿Puede abrir un chat en Social con lo que se ha elegido en «Quién puede escribirte»? */
const open = (messages: ModeSettings['messages'], peerId: string) => {
  rememberModes(MODES.map((mode) => ({ mode, ...MODE_DEFAULTS[mode], messages })));
  return withModeSettings(pillarChatRules()).social!.open!(peerId);
};

describe('Quién puede escribirte (NUC-10)', () => {
  beforeEach(() => signedIn());

  test('«Seguidores» deja escribir a quien te sigue y a nadie más, y no lo pregunta cada vez', async () => {
    const calls = mockServer({
      '/v1/profiles': [profile(LAIA, 'laia'), profile(JORDI, 'jordi')],
      '/v1/social/profiles/laia': [social(LAIA, 'laia', true)],
      '/v1/social/profiles/jordi': [social(JORDI, 'jordi', false)],
    });
    expect(await open('followers', LAIA)).toBe(true);
    expect(await open('followers', JORDI)).toBe(false);
    expect(await open('followers', JORDI)).toBe(false);
    expect(calls.filter(({ path }) => path === '/v1/profiles')).toHaveLength(2);
  });

  test('«Todos» y «Nadie» no preguntan a Social', async () => {
    const calls = mockServer({});
    expect(await open('everyone', JORDI)).toBe(true);
    expect(await open('nobody', LAIA)).toBe(false);
    expect(calls).toEqual([]);
  });
});
