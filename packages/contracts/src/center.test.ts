import {
  noticeForOldApp,
  noticeOf,
  noticePerRef,
  ReceivedNoticesSchema,
  STORY_MENTION,
} from './index';

const at = new Date('2026-12-26T10:00:00.000Z');
const REF = '01900000-0000-7000-8000-000000000009';

describe('Avisos del centro (TRV-04)', () => {
  test('la primera app solo recibe los tipos que conoce', () => {
    const table = noticeOf('comida.table', 'a', { at });
    expect(noticeForOldApp(table)).toEqual(table);
    expect(noticeForOldApp(noticeOf('comida.order', 'b', { at }))).toBeNull();
    expect(noticeForOldApp(noticeOf('seguridad.measure', 'c', { at }))).toBeNull();
    expect(noticeForOldApp(noticeOf('banco.requestPaid', 'd', { at }))?.kind).toBe('banco.payment');
    expect(noticeForOldApp(noticeOf('tienda.returnComing', 'e', { at }))?.kind).toBe(
      'tienda.return',
    );
  });

  test('una mención en una historia no le abre una publicación que no existe', () => {
    const mention = noticeOf('social.mention', 'a', { at, ref: REF, detail: STORY_MENTION });
    expect(noticeForOldApp(mention)).toMatchObject({ ref: null, detail: null });
  });

  test('lo que no se sabe enseñar se salta, pero cuenta para saber hasta dónde se ha visto', () => {
    const known = noticeOf('comida.table', 'a', { at });
    const later = '2026-12-26T11:00:00.000Z';
    const future = { ...known, id: 'x', kind: 'comida.dron', at: later };
    expect(ReceivedNoticesSchema.parse({ notices: [future, known], unread: 2 })).toEqual({
      notices: [known],
      unread: 2,
      newest: later,
    });
    expect(ReceivedNoticesSchema.parse({ notices: [], unread: 0 }).newest).toBeNull();
  });

  test('lo que espera en un mismo sitio es un solo aviso con su cuenta', () => {
    const row = (id: string, ref: string) => ({ id, ref, at });
    const merged = noticePerRef('comida.order', [row('3', 'x'), row('2', 'y'), row('1', 'x')]);
    expect(merged.map(({ id, ref, others }) => [id, ref, others])).toEqual([
      ['comida.order:3', 'x', 1],
      ['comida.order:2', 'y', 0],
    ]);
  });
});
