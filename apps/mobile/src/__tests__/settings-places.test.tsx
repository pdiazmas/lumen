/** Ajustes y las partes de LUMEN que encuentra la búsqueda (NUC-16, TRV-05). */
import { act, fireEvent, renderHook, renderRouter, screen } from '@/testing/render';
import { useSettingsGroups } from '@/shell/settingsGroups';
import { compileWith } from '@/testing/pillars';
import '@/shell/i18n';
import { mockServer, routes, signedIn } from '@/testing/router';
import { useSession } from '@/state/session';

beforeEach(() => {
  signedIn();
  mockServer({});
});

test('cada fila de Ajustes lleva a lo suyo, y la primera dice quién eres', async () => {
  compileWith();
  const { result } = await renderHook(() => useSettingsGroups());
  const rows = result.current.flatMap(({ entries }) => entries);
  expect(rows[0]!.subtitle).toBe(`@${useSession.getState().account!.username}`);
  expect(Object.fromEntries(rows.map(({ title, href }) => [title, href]))).toMatchInlineSnapshot(`
    {
      "Accesibilidad": "/ajustes/accesibilidad",
      "Ayuda y soporte": "/ayuda",
      "Centro de privacidad": "/privacidad",
      "Correo y teléfono": "/ajustes/contacto",
      "Idioma y apariencia": "/ajustes/idioma",
      "Información legal": "/legal",
      "Invita a tus amigos": "/ajustes/invitar",
      "LUMEN Plus": "/ajustes/plus",
      "Modos y privacidad": "/ajustes/modos",
      "Nombre de usuario": "/ajustes/usuario",
      "Notificaciones": "/ajustes/notificaciones",
      "Seguridad": "/seguridad",
    }
  `);
});

async function found(query: string) {
  await renderRouter(routes(), { initialUrl: '/buscar' });
  await fireEvent.changeText(screen.getByLabelText('Buscar en LUMEN'), query);
  await act(() => new Promise((done) => setTimeout(done, 400)));
  return (name: string) => screen.queryAllByRole('button', { name: new RegExp(`^${name}`) }).length;
}

test('buscar encuentra partes de LUMEN por el principio de cada palabra, y no se ofrece a sí misma', async () => {
  const seen = await found('sa');
  expect(seen('Mensajes')).toBe(0);
  await act(async () => screen.unmount());
  const both = await found('modos privacidad');
  expect(both('Modos y privacidad')).toBe(1);
  expect(both('Centro')).toBe(0);
  await act(async () => screen.unmount());
  expect((await found('problema'))('Ayuda y soporte')).toBe(1);
  await act(async () => screen.unmount());
  expect((await found('visibilidad'))('Modos y privacidad')).toBe(1);
  await act(async () => screen.unmount());
  expect((await found('buscar'))('Buscar')).toBe(0);
});

test.each([
  ['cerrar sesion', 'Ajustes'],
  ['verificar identidad', 'Seguridad'],
])('buscar «%s» lleva a %s', async (query, place) => {
  expect((await found(query))(place)).toBe(1);
});
