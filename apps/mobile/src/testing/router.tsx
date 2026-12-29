import { ThemeProvider } from '@lumen/ui';
import { Slot } from 'expo-router';
import type { MemoryContext } from 'expo-router/build/testing-library/context-stubs';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { StyleSheet } from 'react-native';

/** Utilidades de prueba compartidas: proveedores, rutas y sesión falsa. */
function Providers({ children }: { children: ReactNode }) {
  const { i18n } = require('@/shell/i18n');
  const { usePreferences } = require('@/state/preferences');
  const theme = usePreferences((s: { theme: 'dark' | 'light' | 'system' }) => s.theme);
  return (
    <I18nextProvider i18n={i18n}>
      <ThemeProvider preference={theme}>{children}</ThemeProvider>
    </I18nextProvider>
  );
}

const ROUTES = [
  'index',
  '(acceso)/_layout',
  '(acceso)/registro',
  '(acceso)/entrar',
  '(acceso)/entrar-con-codigo',
  '(acceso)/codigo',
  '(acceso)/dos-pasos',
  '(acceso)/entrar-con-movil',
  '(acceso)/usuario',
  '(acceso)/passkey',
  '(acceso)/pilares',
  '(acceso)/modos',
  '(acceso)/consentimientos',
  '(acceso)/recuperar/index',
  '(acceso)/recuperar/identidad',
  '(acceso)/recuperar/espera',
  '(acceso)/recuperar/soporte',
  '(congelada)/_layout',
  '(congelada)/congelada',
  '(congelada)/cerrada',
  '(congelada)/reactivar',
  '(pilares)/_layout',
  '(pilares)/inicio',
  '(pilares)/notificaciones',
  '(pilares)/buscar',
  '(pilares)/ajustes/index',
  '(pilares)/ajustes/idioma',
  '(pilares)/ajustes/modos',
  '(pilares)/ajustes/notificaciones',
  '(pilares)/ajustes/accesibilidad',
  '(pilares)/ajustes/plus',
  '(pilares)/ajustes/invitar',
  '(pilares)/ajustes/usuario',
  '(pilares)/ajustes/contacto/index',
  '(pilares)/ajustes/contacto/[canal]',
  'i/[codigo]',
  '(pilares)/ayuda/index',
  '(pilares)/ayuda/nuevo',
  '(pilares)/ayuda/caso/[id]',
  '(pilares)/ayuda/guia/[tema]',
  'legal/index',
  'legal/[doc]',
  'legal/aviso',
  'legal/licencias/index',
  'legal/licencias/[id]',
  '(pilares)/seguridad/emergencia',
  '(pilares)/seguridad/aprobar',
  '(pilares)/privacidad/bloqueados',
  '(pilares)/privacidad/index',
  '(pilares)/privacidad/consentimientos',
  '(pilares)/privacidad/permisos',
  '(pilares)/privacidad/descargar',
  '(pilares)/privacidad/borrar',
  '(pilares)/social/index',
  '(pilares)/social/editar',
  '(pilares)/social/mejores-amigos',
  '(pilares)/social/perfil/[usuario]',
  '(pilares)/social/personas/[id]',
  '(pilares)/social/perfil/index',
  '(pilares)/social/publicacion/[id]',
  '(pilares)/social/editar-publicacion/[id]',
  '(pilares)/social/etiqueta/[tag]',
  '(pilares)/social/crear',
  '(pilares)/social/publicar',
  '(pilares)/social/guardados',
  '(pilares)/social/actividad',
  '(pilares)/social/historias',
  '(pilares)/social/nueva-historia',
  '(pilares)/social/destacada',
  '(pilares)/social/camara',
  '(pilares)/social/editor-video',
  '(pilares)/social/reels',
  '(pilares)/social/explorar',
  '(pilares)/social/lugar',
  '(pilares)/social/etiquetado',
  '(pilares)/social/anuncios/[id]',
  '(pilares)/social/archivo',
  '(pilares)/social/seguridad',
  '(pilares)/social/restringidos',
  '(pilares)/social/silenciados',
  '(pilares)/banco/index',
  '(pilares)/banco/comercios',
  '(pilares)/banco/programados',
  '(pilares)/banco/programar',
  '(pilares)/banco/suscripciones',
  '(pilares)/banco/reclamaciones',
  '(pilares)/banco/cashback',
  '(pilares)/banco/llamada',
  '(pilares)/banco/recibos',
  '(pilares)/banco/movimientos',
  '(pilares)/banco/movimiento/[id]',
  '(pilares)/banco/recargar',
  '(pilares)/banco/enviar',
  '(pilares)/banco/importe',
  '(pilares)/banco/peticiones',
  '(pilares)/banco/tarjetas',
  '(pilares)/banco/tarjeta/[id]',
  '(pilares)/banco/tarjeta-fisica',
  '(pilares)/banco/huchas',
  '(pilares)/banco/sacar',
  '(pilares)/banco/transferir',
  '(pilares)/banco/dividir',
  '(pilares)/banco/divididos',
  '(pilares)/banco/resumen',
  '(pilares)/banco/extracto',
  '(pilares)/banco/comisiones',
  '(pilares)/banco/hucha/[id]',
  '(pilares)/trabajo/index',
  '(pilares)/trabajo/oferta/[id]',
  '(pilares)/trabajo/candidaturas',
  '(pilares)/comida/plan',
  '(pilares)/social/eventos/index',
  '(pilares)/social/eventos/nuevo',
  '(pilares)/social/eventos/[id]',
  '(pilares)/trabajo/alertas',
  '(pilares)/trabajo/cartas',
  '(pilares)/trabajo/pendientes',
  '(pilares)/trabajo/alerta/[id]',
  '(pilares)/trabajo/perfil',
  '(pilares)/trabajo/empresa/[id]',
  '(pilares)/trabajo/empresas/index',
  '(pilares)/trabajo/empresas/[id]/index',
  '(pilares)/trabajo/empresas/[id]/publicar',
  '(pilares)/trabajo/empresas/[id]/equipo',
  '(pilares)/trabajo/candidatos/[id]',
  '(pilares)/citas/ajustes',
  '(pilares)/citas/cita/[id]',
  '(pilares)/citas/cita-en-curso',
  '(pilares)/citas/consejos',
  '(pilares)/citas/index',
  '(pilares)/citas/likes',
  '(pilares)/citas/match/[id]',
  '(pilares)/citas/matches',
  '(pilares)/citas/mi-perfil',
  '(pilares)/citas/ocultos',
  '(pilares)/citas/perfil',
  '(pilares)/citas/persona/[id]',
  '(pilares)/citas/planes',
  '(pilares)/citas/preferencias',
  '(pilares)/citas/terminados',
  '(pilares)/comida/grupo/[id]',
  '(pilares)/comida/index',
  '(pilares)/comida/restaurante/[id]',
  '(pilares)/comida/carrito',
  '(pilares)/comida/pedido/[id]',
  '(pilares)/comida/pedidos',
  '(pilares)/comida/direcciones',
  '(pilares)/comida/reservas',
  '(pilares)/comida/listas',
  '(pilares)/comida/lista/[id]',
  '(pilares)/comida/reservar/[id]',
  '(pilares)/comida/resenas/[id]',
  '(pilares)/comida/mis-restaurantes',
  '(pilares)/comida/abrir',
  '(pilares)/comida/editar/[id]',
  '(pilares)/comida/liquidaciones/[id]',
  '(pilares)/comida/panel/[id]',
  '(pilares)/comida/carta/[id]',
  '(pilares)/comida/ventas/[id]',
  '(pilares)/comida/plato/[id]',
  '(pilares)/tienda/index',
  '(pilares)/tienda/pedidos',
  '(pilares)/tienda/carrito',
  '(pilares)/tienda/comprar',
  '(pilares)/tienda/ventas',
  '(pilares)/tienda/vender',
  '(pilares)/tienda/producto/[id]',
  '(pilares)/tienda/tiendas/[id]',
  '(pilares)/tienda/pedido/[id]',
  '(pilares)/tienda/mi-tienda',
  '(pilares)/tienda/editar/[id]',
  '(pilares)/trabajo/restaurante/[id]',
  '(pilares)/seguridad/index',
  '(pilares)/seguridad/sesiones',
  '(pilares)/seguridad/passkeys',
  '(pilares)/seguridad/dos-pasos',
  '(pilares)/seguridad/denuncias',
  '(pilares)/seguridad/denunciar/[cuenta]',
  '(pilares)/verificacion/index',
  '(pilares)/verificacion/captura',
  '(pilares)/verificacion/estado',
  '(pilares)/mensajes/index',
  '(pilares)/mensajes/[id]',
  '(pilares)/mensajes/nuevo',
  '(pilares)/mensajes/verificar/[id]',
  '(pilares)/mensajes/copia',
  '(pilares)/mensajes/grupo/nuevo',
  '(pilares)/mensajes/grupo/[id]',
  '(pilares)/mensajes/evento/[id]',
  '(pilares)/mensajes/contacto/[id]',
  '(pilares)/mensajes/temporales/[id]',
  '(pilares)/mensajes/archivo/[id]',
  '(pilares)/mensajes/una-vez/[id]',
  '(pilares)/mensajes/solicitudes',
  '(pilares)/mensajes/privacidad',
  '(pilares)/mensajes/llamadas',
  '(pilares)/llamada/actual',
  '(pilares)/llamada/entrante',
  '(pilares)/llamada/[id]',
];

export function routes(): MemoryContext {
  const table: MemoryContext = {
    _layout: () => (
      <Providers>
        <Slot />
      </Providers>
    ),
  };
  for (const route of ROUTES) table[route] = require(`@/app/${route}`).default;
  return table;
}

export const flat = (el: { props: { style?: unknown } }) =>
  StyleSheet.flatten(el.props.style as never) as Record<string, unknown>;

export const TEST_ACCOUNT = {
  id: '01900000-0000-7000-8000-000000000001',
  username: 'martasoler',
  displayName: 'Marta Soler',
  status: 'active' as const,
  frozenAt: null,
  verified: false,
  verification: 'none' as const,
  secondFactor: false,
  passkeys: 0,
};

const future = new Date(Date.now() + 3600_000).toISOString();
export const TEST_TOKENS = {
  accessToken: 'acceso-de-prueba-0123456789', // gitleaks:allow (token sintético de pruebas)
  accessExpiresAt: future,
  refreshToken: 'refresco-de-prueba-0123456789', // gitleaks:allow (token sintético de pruebas)
  refreshExpiresAt: future,
};

export function signedIn() {
  const { useSession } = require('@/state/session');
  useSession.setState({
    status: 'signedIn',
    tokens: TEST_TOKENS,
    account: TEST_ACCOUNT,
    accountFresh: true,
  });
}

export function signedOut() {
  const { useSession } = require('@/state/session');
  const { useAccessFlow } = require('@/state/accessFlow');
  useSession.setState({ status: 'signedOut', tokens: null, account: null });
  useAccessFlow.getState().reset();
}

class ServerFailure {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly headers: Record<string, string>,
  ) {}
}
/** Respuesta de error del servidor para `mockServer`, con el código del contrato. */
export const serverFailure = (status: number, code: string, headers: Record<string, string> = {}) =>
  new ServerFailure(status, code, headers);

/** Para `mockServer`: la petición sale y no llega respuesta. */
export const noAnswer = () => new TypeError('Network request failed');

/** Respuestas falsas del servidor por ruta, en orden de llegada. */
export function mockServer(responses: Record<string, unknown[]>) {
  /** `query` solo aparece si la URL lleva parámetros. */
  const calls: { path: string; query?: string; body: unknown }[] = [];
  global.fetch = jest.fn(async (url: string, init?: { body?: unknown }) => {
    const { pathname: path, search: query } = new URL(url);
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body;
    // La bienvenida despierta el servidor cada vez que sale: no es de lo que trata ninguna prueba.
    if (path !== '/v1/health') calls.push(query ? { path, query, body } : { path, body });
    const next = responses[path]?.shift();
    if (next === undefined) return { ok: true, status: 204, json: async () => null };
    if (next instanceof TypeError) throw next;
    if (next instanceof ServerFailure) {
      const error = { code: next.code, message: '' };
      return {
        ok: false,
        status: next.status,
        headers: new Headers(next.headers),
        json: async () => ({ error }),
      };
    }
    return { ok: true, status: 200, json: async () => next };
  }) as unknown as typeof fetch;
  return calls;
}

/** Lo que contesta el servidor al confirmar la identidad con un código. */
export const confirmationReplies = () => ({
  '/v1/account/confirmation': [
    {
      challengeId: 'c'.repeat(32),
      expiresAt: new Date(Date.now() + 600_000).toISOString(),
      resendAfterSeconds: 45,
      channel: 'phone',
    },
  ],
  '/v1/account/confirmation/verify': [null],
});
