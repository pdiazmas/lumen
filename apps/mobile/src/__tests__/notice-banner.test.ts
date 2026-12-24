import { freshNotices } from '@/shell/NoticeBanner';

const at = (minute: number) => `2026-12-23T10:${String(minute).padStart(2, '0')}:00.000Z`;

describe('avisos nuevos dentro de la app', () => {
  test('cuenta los avisos que se han sumado', () => {
    expect(freshNotices({ unread: 1, latest: at(1) }, { unread: 3, latest: at(5) })).toBe(2);
  });

  test('un aviso que se agrupa con otro sin leer también cuenta', () => {
    expect(freshNotices({ unread: 2, latest: at(1) }, { unread: 2, latest: at(4) })).toBe(1);
  });

  test('sin cambios, o tras leerlos, no avisa', () => {
    expect(freshNotices({ unread: 2, latest: at(1) }, { unread: 2, latest: at(1) })).toBe(0);
    expect(freshNotices({ unread: 2, latest: at(1) }, { unread: 0, latest: at(1) })).toBe(0);
  });
});
