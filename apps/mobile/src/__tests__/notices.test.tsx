import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { APPLICATION_STATUSES, NOTICE_KINDS, type Notice, type NoticeKind } from '@lumen/contracts';
import { createI18n, languages } from '@lumen/i18n';
import { router } from 'expo-router';
import { noticesArrived } from '@/center/fresh';
import { noticeTarget, noticeText } from '@/center/text';
import { act, fireEvent, renderRouter, screen, waitFor } from '@/testing/render';
import { mockServer, routes, serverFailure, signedIn } from '@/testing/router';

const ACTOR = {
  accountId: '01900000-0000-7000-8000-000000000008',
  username: 'laiagiro',
  displayName: 'Laia Giró',
  verified: true,
};
const DETAIL: Partial<Record<NoticeKind, string>> = {
  'seguridad.session': 'MacBook Air',
  'banco.payment': '1250',
  'banco.request': '1250',
  'banco.charge': '1250',
  'banco.income': '1250',
  'trabajo.status': APPLICATION_STATUSES[0],
  'comida.table': '2026-12-26T21:00',
};
const make = (kind: NoticeKind, change: Partial<Notice> = {}): Notice => ({
  id: kind,
  kind,
  topic: kind.split('.')[0] as Notice['topic'],
  actors: [ACTOR],
  others: 0,
  ref: '01900000-0000-7000-8000-0000000000aa',
  detail: DETAIL[kind] ?? null,
  at: new Date().toISOString(),
  ...change,
});
const FORMATS = {
  euros: (cents: number) => `${cents / 100} €`,
  date: (iso: string) => iso.replace('T', ' '),
};
/** ¿Hay una pantalla para esta dirección? */
const screenOf = (href: unknown) => {
  const path = typeof href === 'string' ? href : (href as { pathname: string }).pathname;
  const base = join(__dirname, '../app/(pilares)', path);
  return existsSync(`${base}.tsx`) || existsSync(`${base}/index.tsx`) ? path : `${path} NO EXISTE`;
};

describe.each(languages)('texto de cada aviso en %s', (lng) => {
  const { t } = createI18n(lng);
  test.each(NOTICE_KINDS)('%s: sin claves ni variables a la vista', (kind) => {
    for (const actors of [[ACTOR], []]) {
      const { title, subtitle } = noticeText(make(kind, { actors, others: 2 }), t, FORMATS);
      for (const text of [title, subtitle]) {
        expect(text).not.toMatch(/center\.|trabajo\.status|\{\{|undefined|NaN/);
        expect(text.trim()).not.toBe('');
      }
    }
  });
  test.each(APPLICATION_STATUSES)('candidatura «%s» con su texto', (detail) => {
    expect(noticeText(make('trabajo.status', { detail }), t, FORMATS).title).not.toMatch(
      /trabajo\.status/,
    );
  });
});

test.each(NOTICE_KINDS)('%s lleva a una pantalla que existe, con y sin referencia', (kind) => {
  for (const change of [{}, { ref: null }, { ref: null, actors: [] }]) {
    const target = noticeTarget(make(kind, change));
    expect(screenOf(target)).not.toContain('NO EXISTE');
  }
});

test('los importes de Banco salen de los céntimos, no de otro campo', () => {
  const { t } = createI18n('es');
  expect(noticeText(make('banco.payment'), t, FORMATS).title).toContain('12.5 €');
  expect(noticeText(make('banco.request'), t, FORMATS).title).not.toBe(
    noticeText(make('banco.payment'), t, FORMATS).title,
  );
  expect(noticeText(make('banco.charge'), t, FORMATS).title).not.toBe(
    noticeText(make('banco.income'), t, FORMATS).title,
  );
});

describe('centro de avisos', () => {
  beforeEach(signedIn);
  const like = make('social.like');
  const order = make('tienda.order', { actors: [] });
  const down = () => serverFailure(500, 'INTERNAL');
  const open = () => renderRouter(routes(), { initialUrl: '/notificaciones' });
  const seen = (calls: { path: string; body: unknown }[]) =>
    calls.filter(({ path }) => path === '/v1/notices/seen').map(({ body }) => body);

  test('al abrirlo quedan vistos hasta el más reciente que se enseña (DAT-04)', async () => {
    const found = { notices: [like], unread: 1 };
    const calls = mockServer({ '/v1/notices': [found, found, found] });
    await open();
    await screen.findByText(/Laia/);
    expect(seen(calls)[0]).toEqual({ until: like.at });
  });

  test('un aviso que esta app no sabe enseñar también queda visto (H5-06)', async () => {
    const future = { ...like, id: 'x', kind: 'social.nuevo', at: '2026-12-31T10:00:00.000Z' };
    const found = { notices: [future, like], unread: 2 };
    const calls = mockServer({ '/v1/notices': [found, found, found] });
    await open();
    await screen.findByText(/Laia/);
    expect(seen(calls)[0]).toEqual({ until: future.at });
  });

  test('debajo de otra pantalla no se marca nada; al volver, sí (S3-01)', async () => {
    const newer = make('tienda.order', { actors: [], at: '2099-01-01T00:00:00.000Z' });
    const first = { notices: [like], unread: 0 };
    const calls = mockServer({ '/v1/notices': [first, first] });
    await open();
    await screen.findByText(/Laia/);
    await act(async () => router.push('/ajustes/idioma'));
    const later = { notices: [newer, like], unread: 1 };
    mockServer({ '/v1/notices': [later, later, later] });
    await act(async () => noticesArrived());
    expect(seen(calls)).toEqual([]);
    const again = mockServer({ '/v1/notices': [later, later, later] });
    await act(async () => router.back());
    await waitFor(() => expect(seen(again)).toContainEqual({ until: newer.at }));
  });

  test('si falla marcarlos como vistos, los avisos se enseñan igual', async () => {
    const found = { notices: [like], unread: 1 };
    mockServer({
      '/v1/notices': [found, found, found],
      '/v1/notices/seen': [down(), down(), down()],
    });
    await open();
    expect(await screen.findByText(/Laia/)).toBeTruthy();
  });

  test('si no cargan, lo dice y deja reintentar (ROB-56)', async () => {
    const replies: unknown[] = [down(), down(), down(), down()];
    mockServer({ '/v1/notices': replies });
    await open();
    const retry = await screen.findByRole('button', { name: 'Reintentar' });
    replies.splice(0, replies.length, { notices: [like], unread: 0 });
    await fireEvent.press(retry);
    expect(await screen.findByText(/Laia/)).toBeTruthy();
  });

  test('si un pilar no contesta se dice cuál, y no se marca nada como visto (DAT-01)', async () => {
    const found = { notices: [like], unread: 1, failed: ['banco'] };
    const calls = mockServer({ '/v1/notices': [found, found, found] });
    await open();
    expect(await screen.findByText(/Banco/)).toBeTruthy();
    expect(screen.getByText(/Laia/)).toBeTruthy();
    expect(seen(calls)).toEqual([]);
  });

  test('un aviso de una versión más nueva se salta y los demás se ven (DAT-02)', async () => {
    const found = { notices: [{ ...like, id: 'x', kind: 'social.futuro' }, like], unread: 0 };
    mockServer({ '/v1/notices': [found, found, found] });
    await open();
    expect(await screen.findByText(/Laia/)).toBeTruthy();
  });

  test('el filtro enseña solo ese pilar', async () => {
    const found = { notices: [like, order], unread: 0 };
    mockServer({ '/v1/notices': [found, found, found] });
    await open();
    await fireEvent.press(await screen.findByRole('button', { name: 'Tienda' }));
    expect(screen.queryByText(/Laia/)).toBeNull();
  });
});
