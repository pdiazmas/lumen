import { STORY_MENTION, type HomeItem, type Notice, type PublicProfile } from '@lumen/contracts';
import type { IconName } from '@lumen/ui';
import type { Href } from 'expo-router';
import type { TFunction } from 'i18next';
import { joinList } from '@/shell/joinList';

const nameOf = (p: PublicProfile) => p.displayName?.split(' ')[0] ?? `@${p.username}`;

/** «Laia y Carla», con la conjunción de cada idioma. */
const listOf = (people: PublicProfile[], t: TFunction) => joinList(people.map(nameOf), t);

export const TOPIC_ICONS: Record<Notice['topic'], IconName> = {
  seguridad: 'candado',
  social: 'social',
  citas: 'citas',
  banco: 'banco',
  trabajo: 'trabajo',
  comida: 'comida',
  tienda: 'tienda',
};

type SocialKind =
  'comment' | 'mention' | 'follow' | 'collab' | 'event' | 'eventCancelled' | 'request' | 'accepted';

/** Lo que le pasa a quien compró sin que la tienda haga nada. */
type ShopNews = 'returnReady' | 'returnEnding' | 'returnLapsed' | 'recalled';

/** Lo que contesta la persona a un contrato, si no es firmarlo. */
const ANSWERS: Record<string, 'refused' | 'renounced' | 'released' | 'hoursAsked'> = {
  horas: 'hoursAsked',
  rechazado: 'refused',
  renuncia: 'renounced',
  acordado: 'released',
};

/** Lo que la empresa pide sobre un contrato ya firmado; con cualquier otra cosa, lo ha anulado. */
const ASKED: Record<string, 'releaseAsked' | 'hoursAsked'> = {
  peticion: 'releaseAsked',
  horas: 'hoursAsked',
};

/** Cómo se escriben los importes y las fechas en el idioma de la persona. */
interface Formats {
  euros: (cents: number) => string;
  date: (iso: string) => string;
}

/** El aviso es de algo que se ha vendido, no de una compra propia. */
const isSale = ({ detail }: Notice) => detail === 'venta';

/** Título y subtítulo de un aviso en el idioma del móvil. El servidor no manda textos (D-93). */
export function noticeText(notice: Notice, t: TFunction, { euros, date }: Formats) {
  const [first] = notice.actors;
  const name = first ? nameOf(first) : '';
  const more = notice.actors.length - 1 + notice.others;
  const topic = t(`center.topic.${notice.topic}`);
  switch (notice.kind) {
    case 'seguridad.session':
      return {
        title: t('center.notice.session', { device: notice.detail ?? '' }),
        subtitle: t('center.notice.sessionSub'),
      };
    case 'seguridad.approval':
      return {
        title: t('center.notice.approval', { device: notice.detail ?? '' }),
        subtitle: t('center.notice.approvalSub'),
      };
    case 'seguridad.decision':
      return { title: t('center.notice.decision'), subtitle: t('center.notice.decisionSub') };
    case 'seguridad.measure':
      return { title: t('center.notice.measure'), subtitle: t('center.notice.measureSub') };
    case 'seguridad.appeal':
      return { title: t('center.notice.appeal'), subtitle: t('center.notice.appealSub') };
    case 'seguridad.soporte':
      return notice.detail === 'resuelto'
        ? { title: t('center.notice.supportDone'), subtitle: t('center.notice.supportDoneSub') }
        : { title: t('center.notice.support'), subtitle: t('center.notice.supportSub') };
    case 'seguridad.verificacion':
      return notice.detail === 'approved'
        ? { title: t('kyc.approved'), subtitle: t('center.notice.verifiedSub') }
        : { title: t('kyc.rejected'), subtitle: t('kyc.rejectedText') };
    case 'citas.match':
      return { title: t('center.notice.match', { name }), subtitle: t('center.notice.matchSub') };
    case 'citas.like':
      return first
        ? { title: t('center.notice.datingLikeBy', { name, count: more }), subtitle: topic }
        : { title: t('center.notice.datingLike', { count: notice.others }), subtitle: topic };
    case 'banco.payment':
    case 'banco.request': {
      // El importe llega en céntimos en `detail`; el concepto no sale de Banco.
      const amount = euros(Number(notice.detail ?? 0));
      const key = notice.kind === 'banco.payment' ? 'payment' : 'moneyRequest';
      return { title: t(`center.notice.${key}`, { name, amount }), subtitle: topic };
    }
    case 'banco.charge':
    case 'banco.income': {
      const amount = euros(Number(notice.detail ?? 0));
      const key = notice.kind === 'banco.charge' ? 'charge' : 'income';
      return { title: t(`center.notice.${key}`, { amount }), subtitle: topic };
    }
    case 'banco.scheduledPaid':
    case 'banco.requestPaid':
    case 'banco.requestDeclined': {
      const amount = euros(Number(notice.detail ?? 0));
      const key = notice.kind.slice('banco.'.length) as
        'scheduledPaid' | 'requestPaid' | 'requestDeclined';
      return { title: t(`center.notice.${key}`, { name, amount }), subtitle: topic };
    }
    case 'banco.budget':
      return {
        title: t('center.notice.budget', { percent: notice.detail ?? '100' }),
        subtitle: topic,
      };
    case 'banco.cardDeclined':
      return {
        title: t('center.notice.cardDeclined', { amount: euros(Number(notice.detail ?? 0)) }),
        subtitle: t('center.notice.cardDeclinedSub'),
      };
    case 'banco.hold':
      return { title: t('center.notice.hold'), subtitle: t('center.notice.holdSub') };
    case 'banco.newPayee':
    case 'banco.scheduled': {
      const amount = euros(Number(notice.detail ?? 0));
      const key = notice.kind === 'banco.newPayee' ? 'newPayee' : 'scheduled';
      return { title: t(`center.notice.${key}`, { amount }), subtitle: t('center.notice.notYou') };
    }
    case 'banco.scheduledFailed':
      return {
        title: t('center.notice.scheduledFailed', { amount: euros(Number(notice.detail ?? 0)) }),
        subtitle: t('center.notice.scheduledFailedSub'),
      };
    case 'trabajo.status':
      return {
        title: t('center.notice.jobStatus', { status: t(`trabajo.status.${notice.detail}`) }),
        subtitle: topic,
      };
    case 'trabajo.closed':
      return { title: t('center.notice.jobEnded'), subtitle: t('center.notice.jobEndedSub') };
    case 'trabajo.collect':
      return { title: t('center.notice.jobCollect'), subtitle: t('center.notice.jobCollectSub') };
    case 'trabajo.unpaid':
      return { title: t('center.notice.jobUnpaid'), subtitle: t('center.notice.jobUnpaidSub') };
    case 'trabajo.owner':
      return { title: t('center.notice.jobOwner'), subtitle: t('center.notice.jobOwnerSub') };
    case 'trabajo.contract':
      return { title: t('center.notice.contract'), subtitle: t('center.notice.contractSub') };
    case 'comida.table':
      return {
        title: t('center.notice.tableFree', { when: date(notice.detail ?? notice.at) }),
        subtitle: t('center.notice.tableFreeSub'),
      };
    case 'trabajo.invite':
      if (notice.detail === 'traspaso')
        return { title: t('center.notice.jobOffered'), subtitle: t('center.notice.jobInviteSub') };
      return { title: t('center.notice.jobInvite'), subtitle: t('center.notice.jobInviteSub') };
    case 'trabajo.applicants':
      return {
        title: t('center.notice.applicants', { count: notice.others + 1 }),
        subtitle: t('center.notice.applicantsSub'),
      };
    case 'trabajo.hidden':
      return { title: t('center.notice.jobHidden'), subtitle: topic };
    case 'trabajo.owed':
      return {
        title: t('center.notice.shiftOwed', { count: notice.others + 1 }),
        subtitle: t('center.notice.shiftOwedSub'),
      };
    case 'trabajo.signed':
      return {
        title: t(`center.notice.${ANSWERS[notice.detail ?? ''] ?? 'signed'}`),
        subtitle: topic,
      };
    case 'trabajo.voided':
      return {
        title: t(`center.notice.${ASKED[notice.detail ?? ''] ?? 'voided'}`),
        subtitle: t('center.notice.voidedSub'),
      };
    case 'comida.rejected':
      return { title: t('center.notice.rejected'), subtitle: t('center.notice.rejectedSub') };
    case 'comida.tableCancelled':
      return {
        title: t('center.notice.tableCancelled'),
        subtitle: t('center.notice.tableCancelledSub'),
      };
    case 'comida.order':
      return {
        title: t('center.notice.foodOrder', { count: notice.others + 1 }),
        subtitle: t('center.notice.foodOrderSub'),
      };
    case 'comida.booking':
      return {
        title: t('center.notice.booking', { count: notice.others + 1 }),
        subtitle: t('center.notice.bookingSub'),
      };
    case 'comida.bookingGone':
      return {
        title: t('center.notice.bookingGone', { count: notice.others + 1 }),
        subtitle: t('center.notice.bookingGoneSub'),
      };
    case 'comida.claim':
      return { title: t('center.notice.claim'), subtitle: t('center.notice.claimSub') };
    case 'comida.verdict':
      return { title: t('center.notice.verdict'), subtitle: t('center.notice.verdictSub') };
    case 'comida.denied':
      return {
        title: t('center.notice.orderDenied'),
        subtitle: t('center.notice.orderDeniedSub'),
      };
    case 'tienda.shipped':
      return { title: t('center.notice.shopShipped'), subtitle: topic };
    case 'tienda.delivered':
      return {
        title: t('center.notice.shopDelivered'),
        subtitle: t('center.notice.shopDeliveredSub'),
      };
    case 'tienda.verdict':
      return {
        title: t(isSale(notice) ? 'center.notice.saleVerdict' : 'center.notice.shopVerdict'),
        subtitle: t('center.notice.verdictSub'),
      };
    case 'tienda.review':
      return isSale(notice)
        ? { title: t('center.notice.saleReview'), subtitle: t('center.notice.saleReviewSub') }
        : { title: t('center.notice.shopReview'), subtitle: t('center.notice.shopReviewSub') };
    case 'tienda.returnReady':
    case 'tienda.returnEnding':
    case 'tienda.returnLapsed':
    case 'tienda.recalled': {
      const news = notice.kind.slice('tienda.'.length) as ShopNews;
      return { title: t(`center.notice.${news}`), subtitle: t(`center.notice.${news}Sub`) };
    }
    case 'tienda.claim':
      return { title: t('center.notice.shopClaim'), subtitle: t('center.notice.shopClaimSub') };
    case 'tienda.disputed':
      return {
        title: t('center.notice.shopDisputed'),
        subtitle: t('center.notice.shopDisputedSub'),
      };
    case 'tienda.cancelled':
      return {
        title: t(isSale(notice) ? 'center.notice.saleCancelled' : 'center.notice.shopCancelled'),
        subtitle: t(
          isSale(notice) ? 'center.notice.saleCancelledSub' : 'center.notice.shopCancelledSub',
        ),
      };
    case 'tienda.refunded':
      return {
        title: t(isSale(notice) ? 'center.notice.saleRefunded' : 'center.notice.shopRefunded'),
        subtitle: topic,
      };
    case 'tienda.paid':
      return {
        title: t('center.notice.shopPaid', { count: notice.others + 1 }),
        subtitle: t('center.notice.shopPaidSub'),
      };
    case 'tienda.dispatch':
      return {
        title: t('center.notice.shopDispatch', { count: notice.others + 1, date: date(notice.at) }),
        subtitle: t('center.notice.shopDispatchSub', { count: notice.others + 1 }),
      };
    case 'tienda.order':
      return { title: t('center.notice.shopOrder'), subtitle: t('center.notice.shopOrderSub') };
    case 'tienda.return':
      return { title: t('center.notice.shopReturn'), subtitle: t('center.notice.shopReturnSub') };
    case 'tienda.returnAsked':
      return {
        title: t('center.notice.shopReturn'),
        subtitle: t('center.notice.shopReturnAskedSub'),
      };
    case 'tienda.returnComing':
      return {
        title: t('center.notice.shopReturnComing'),
        subtitle: t('center.notice.shopReturnComingSub'),
      };
    case 'social.like':
      return { title: t('center.notice.like', { name, count: more }), subtitle: topic };
    default:
      return {
        title: t(`center.notice.${notice.kind.slice('social.'.length) as SocialKind}`, { name }),
        subtitle: topic,
      };
  }
}

/** La portada de un pilar no lleva flecha: abierta desde un aviso, sí, para volver a la lista. */
const section = (
  pathname: '/banco' | '/citas/likes' | '/tienda/vender' | '/trabajo/candidaturas',
): Href => ({
  pathname,
  params: { volver: '1' },
});

const postTarget = ({ ref }: Notice): Href =>
  ref ? { pathname: '/social/publicacion/[id]', params: { id: ref } } : '/social/actividad';

/** A dónde lleva tocar un aviso. */
export function noticeTarget(notice: Notice): Href {
  const [first] = notice.actors;
  switch (notice.kind) {
    case 'seguridad.session':
      // Sin referencia ya está cerrada: lo que toca mirar es la contraseña y las passkeys.
      return notice.ref ? '/seguridad/sesiones' : '/seguridad';
    case 'seguridad.approval':
      return '/seguridad/aprobar';
    case 'seguridad.decision':
    case 'seguridad.measure':
    case 'seguridad.appeal':
      return '/seguridad/denuncias';
    case 'seguridad.soporte':
      return notice.ref ? { pathname: '/ayuda/caso/[id]', params: { id: notice.ref } } : '/ayuda';
    case 'seguridad.verificacion':
      return '/verificacion/estado';
    case 'citas.match':
      return notice.ref
        ? { pathname: '/citas/match/[id]', params: { id: notice.ref } }
        : '/citas/matches';
    case 'citas.like':
      return section('/citas/likes');
    case 'banco.payment':
    case 'banco.charge':
    case 'banco.income':
    case 'banco.scheduledPaid':
    case 'banco.requestPaid':
      return notice.ref
        ? { pathname: '/banco/movimiento/[id]', params: { id: notice.ref } }
        : '/banco/movimientos';
    case 'banco.newPayee':
      return notice.ref
        ? { pathname: '/banco/movimiento/[id]', params: { id: notice.ref, aviso: 'seguridad' } }
        : '/seguridad/emergencia';
    case 'banco.scheduled':
      return { pathname: '/banco/programados', params: { aviso: 'seguridad' } };
    case 'banco.request':
    case 'banco.requestDeclined':
      return '/banco/peticiones';
    case 'banco.budget':
      return '/banco/resumen';
    case 'banco.cardDeclined':
      return notice.ref
        ? { pathname: '/banco/tarjeta/[id]', params: { id: notice.ref } }
        : '/banco/tarjetas';
    case 'banco.hold':
      return section('/banco');
    case 'banco.scheduledFailed':
      return '/banco/programados';
    case 'trabajo.status':
    case 'trabajo.closed':
      return notice.ref
        ? { pathname: '/trabajo/oferta/[id]', params: { id: notice.ref } }
        : section('/trabajo/candidaturas');
    case 'trabajo.collect':
      return section('/banco');
    case 'trabajo.contract':
    case 'trabajo.unpaid':
    case 'trabajo.voided':
      return section('/trabajo/candidaturas');
    case 'trabajo.invite':
      return '/trabajo/empresas';
    case 'trabajo.applicants':
    case 'trabajo.hidden':
      return notice.ref
        ? { pathname: '/trabajo/candidatos/[id]', params: { id: notice.ref } }
        : '/trabajo/empresas';
    case 'trabajo.owner':
    case 'trabajo.owed':
    case 'trabajo.signed':
      return notice.ref
        ? { pathname: '/trabajo/empresas/[id]', params: { id: notice.ref } }
        : '/trabajo/empresas';
    case 'comida.table':
    case 'comida.tableCancelled':
      return '/comida/reservas';
    case 'comida.order':
    case 'comida.booking':
    case 'comida.bookingGone':
    case 'comida.claim':
      return notice.ref
        ? { pathname: '/comida/panel/[id]', params: { id: notice.ref } }
        : '/comida/mis-restaurantes';
    case 'comida.verdict':
      return notice.ref
        ? { pathname: '/comida/ventas/[id]', params: { id: notice.ref } }
        : '/comida/mis-restaurantes';
    case 'comida.denied':
    case 'comida.rejected':
      return notice.ref
        ? { pathname: '/comida/pedido/[id]', params: { id: notice.ref } }
        : '/comida/pedidos';
    case 'tienda.shipped':
    case 'tienda.disputed':
    case 'tienda.cancelled':
    case 'tienda.refunded':
    case 'tienda.delivered':
    case 'tienda.verdict':
    case 'tienda.review':
    case 'tienda.returnReady':
    case 'tienda.returnEnding':
    case 'tienda.returnLapsed':
    case 'tienda.recalled':
      if (isSale(notice)) {
        return notice.ref
          ? { pathname: '/tienda/ventas', params: { venta: notice.ref } }
          : '/tienda/ventas';
      }
      return notice.ref
        ? { pathname: '/tienda/pedido/[id]', params: { id: notice.ref } }
        : '/tienda/pedidos';
    case 'tienda.order':
    case 'tienda.return':
    case 'tienda.returnAsked':
    case 'tienda.returnComing':
    case 'tienda.claim':
    case 'tienda.dispatch':
      return notice.ref
        ? { pathname: '/tienda/ventas', params: { venta: notice.ref } }
        : section('/tienda/vender');
    case 'tienda.paid':
      return '/tienda/ventas';
    case 'social.follow':
    case 'social.accepted':
      return first
        ? { pathname: '/social/perfil/[usuario]', params: { usuario: first.username } }
        : '/social/actividad';
    // Aceptar o rechazar se hace en Actividad: la publicación no tiene esos botones.
    case 'social.collab':
    case 'social.request':
      return '/social/actividad';
    case 'social.event':
    case 'social.eventCancelled':
      return notice.ref
        ? { pathname: '/social/eventos/[id]', params: { id: notice.ref } }
        : '/social/eventos';
    case 'social.mention':
      if (notice.ref && notice.detail === STORY_MENTION)
        return { pathname: '/social/historias', params: { historia: notice.ref } };
      return postTarget(notice);
    case 'social.comment':
      return notice.ref
        ? { pathname: '/social/publicacion/[id]', params: { id: notice.ref, comentarios: '1' } }
        : '/social/actividad';
    default:
      return postTarget(notice);
  }
}

/** Una fila de «Para ti» en Inicio (m-trv-inicio). */
export function homeItemText(item: HomeItem, t: TFunction) {
  const names = listOf(item.actors, t);
  switch (item.kind) {
    case 'citas.matches':
      return {
        title: t('center.home.matches', { count: item.count }),
        subtitle: t('center.home.matchesSub', { names, count: item.actors.length }),
        href: '/citas/matches' as Href,
      };
    case 'citas.likes':
      return {
        title: t('center.home.likes', { count: item.count }),
        subtitle: t('center.home.likesSub'),
        href: '/citas/likes' as Href,
      };
    case 'banco.requests':
      return {
        title: t('center.home.moneyRequests', { count: item.count }),
        subtitle: t('center.home.moneyRequestsSub', { names, count: item.actors.length }),
        href: '/banco/peticiones' as Href,
      };
    case 'social.posts': {
      const extra = item.count - item.actors.length;
      return {
        title: t('center.home.posts', { names, count: item.actors.length }),
        subtitle: extra ? t('center.home.postsMore', { count: extra }) : t('center.topic.social'),
        href: '/social' as Href,
      };
    }
  }
}
