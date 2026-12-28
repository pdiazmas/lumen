import {
  CLAIM_HISTORY_DAYS,
  type AnalyticsEventName,
  type DecisionAction,
  type DecisionGround,
  type Detection,
  type IssueReason,
  type ModerationOrigin,
  type ModerationReason,
  type ModerationTarget,
  type QueueName,
  type StaffAccount,
  type StaffOrderClaim,
  type StaffRole,
  type VerificationState,
} from '@lumen/contracts';

/** Textos del panel interno. Solo en español: lo usa el equipo de operaciones (D-99). */
export const ORIGIN: Record<ModerationOrigin, string> = {
  nucleo: 'Núcleo',
  social: 'Social',
  banco: 'Banco',
  trabajo: 'Trabajo',
  citas: 'Citas',
  comida: 'Comida',
  tienda: 'Tienda',
  empresas: 'Empresas',
};

/** Eventos de uso (TRV-12), en recuentos anónimos. */
export const USAGE_EVENT: Record<AnalyticsEventName, string> = {
  'pilar.abierto': 'Pilar abierto',
  'social.publicado': 'Publicación en Social',
  'citas.like': 'Like en Citas',
  'citas.match': 'Match en Citas',
  'mensajes.chat-abierto': 'Chat abierto',
  'soporte.caso-abierto': 'Caso de soporte',
  'plus.suscrito': 'Suscripción a Plus',
  'invitacion.compartida': 'Invitación compartida',
  'recorrido.cruzado': 'Recorrido entre pilares',
  'app.arranque-rapido': 'Arranque en menos de 2 s',
  'app.arranque-lento': 'Arranque de 2 s o más',
};

/** Qué dice el cliente que pasó con su pedido de Comida. */
export const CLAIM_REASON: Record<IssueReason, string> = {
  'no-llego': 'No llegó',
  'falta-algo': 'Falta algo',
  'llego-mal': 'Llegó mal',
};

export const REASON: Record<ModerationReason, string> = {
  acoso: 'Acoso o amenazas',
  suplantacion: 'Suplantación',
  fraude: 'Fraude o estafa',
  sexual: 'Contenido sexual no deseado',
  odio: 'Violencia u odio',
  discriminacion: 'Discriminación',
  menor: 'Menor de edad',
  ilegal: 'Contenido ilegal',
  spam: 'Spam',
  otro: 'Otro motivo',
};

export const TARGET: Record<ModerationTarget, string> = {
  cuenta: 'Cuenta',
  perfil: 'Perfil',
  publicacion: 'Publicación',
  comentario: 'Comentario',
  historia: 'Historia',
  tienda: 'Tienda',
  evento: 'Evento',
  producto: 'Producto',
  oferta: 'Oferta de trabajo',
  resena: 'Reseña',
  respuesta: 'Respuesta a una reseña',
  local: 'Restaurante',
  lista: 'Lista de restaurantes',
  mensajes: 'Mensajes',
  enlace: 'Enlace',
};

export const DETECTION: Record<Detection, string> = {
  usuario: 'Denuncia de usuario',
  automatica: 'Automática',
  aviso: 'Aviso de contenido ilegal',
};

export const ACTION: Record<DecisionAction, string> = {
  retirar: 'Retirar contenido',
  restringir: 'Restringir',
  cerrar: 'Cerrar cuenta',
  avisar: 'Avisar',
  'sin-infraccion': 'Sin infracción',
};

export const GROUND: Record<DecisionGround, string> = {
  condiciones: 'Incumple las condiciones de LUMEN',
  ilegal: 'Contenido ilegal',
};

export const QUEUE: Record<QueueName, string> = {
  kyc: 'Verificación de identidad',
  moderation: 'Moderación',
  fraud: 'Fraude',
  support: 'Soporte',
};

export const ROLE: Record<StaffRole, string> = {
  operaciones: 'Operaciones',
  moderacion: 'Moderación',
  verificacion: 'Verificación',
  soporte: 'Soporte',
  fraude: 'Fraude',
  seguridad: 'Seguridad',
};

export const ACCOUNT_STATUS: Record<StaffAccount['status'], string> = {
  activa: 'Activa',
  congelada: 'Congelada',
  restringida: 'Restringida',
  cerrada: 'Cerrada',
};

export const VERIFICATION: Record<VerificationState, string> = {
  none: 'Sin verificar',
  pending: 'Pendiente',
  approved: 'Verificada',
  rejected: 'Rechazada',
  underage: 'Menor de edad',
};

/** Resultado de cada verificación en el historial de la ficha. */
export const VERIFICATION_RESULT: Record<string, string> = {
  pending: 'Sin terminar',
  needs_review: 'En revisión',
  approved: 'Aprobada',
  rejected: 'Rechazada',
  underage: 'Menor de edad',
};

export const reports = (count: number) => (count === 1 ? '1 denuncia' : `${count} denuncias`);

/** Si una cuenta tiene una medida en vigor y, para moderación, cuántas denuncias. */
export const standing = ({ measured, reports: count }: StaffAccount) =>
  [measured ? 'Con una medida activa' : 'Sin medidas', count ? reports(count) : null]
    .filter(Boolean)
    .join(' · ');

/** Cómo se nombra a una persona en el panel. */
export const personName = (username: string | null, id: string | null) =>
  username ? `@${username}` : (id ?? 'Sin identificar');

/** Una cuenta dentro de una frase. */
export const accountName = (username: string | null) =>
  username ? `la cuenta @${username}` : 'la cuenta';

const dateFormat = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const timeFormat = new Intl.DateTimeFormat('es-ES', { hour: 'numeric', minute: '2-digit' });

export const formatDate = (iso: string) => dateFormat.format(new Date(iso));
export const formatDateTime = (iso: string) =>
  `${dateFormat.format(new Date(iso))}, ${timeFormat.format(new Date(iso))}`;

/** Cuánto reclama una persona, o cuánto le reclaman a un local o a una tienda, frente a lo que pide. */
export const claimsOf = ({ orders, claims }: StaffOrderClaim['venueHistory']) =>
  `${claims} de ${orders} pedidos con incidencia en ${CLAIM_HISTORY_DAYS} días`;

const euroFormat = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });
/** Importe en céntimos como «30,90 €». */
export const formatEuros = (cents: number) => euroFormat.format(cents / 100);
/** Los céntimos de un importe escrito («12», «12,5» o «12.50»), o 0 si no lo es. */
export const centsOf = (euros: string) =>
  /^\d{1,6}([.,]\d{1,2})?$/.test(euros.trim())
    ? Math.round(Number(euros.trim().replace(',', '.')) * 100)
    : 0;

/** «20 min», «5 h» o «3 d», como en las colas del diseño. */
export function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h`;
  return `${Math.floor(minutes / (24 * 60))} d`;
}

/** Una pestaña con lo que hay esperando dentro: «Reclamaciones (2)». */
export const counted = (name: string, waiting: unknown[] | null) =>
  waiting?.length ? `${name} (${waiting.length})` : name;

export const minutesSince = (iso: string, now = Date.now()) =>
  Math.max(0, Math.floor((now - new Date(iso).getTime()) / 60_000));

/** Alguien ha decidido antes, o ha llegado otra denuncia: el caso ya se ha vuelto a cargar. */
export const CASE_CHANGED =
  'El caso ha cambiado mientras lo mirabas: ha llegado otra denuncia o alguien lo ha decidido. Repásalo antes de decidir; lo que has escrito sigue aquí.';
/** Lo que se dice a quien no puede aprobar algo de otra persona (SEG-52). */
export const NOT_INDEPENDENT =
  'Tiene que contestarla otra persona: ni quien invitó a quien la propone, ni alguien recién llegado.';
