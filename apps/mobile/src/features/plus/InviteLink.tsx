import { Redirect, useLocalSearchParams } from 'expo-router';
import { useSession } from '@/state/session';
import { usePendingInvite } from './pendingInvite';

/**
 * Enlace de invitación /i/<usuario>: guarda el código y lleva al registro, donde se manda al acabar
 * el alta. Con una cuenta ya abierta no se usa: la invitación es para quien aún no está en LUMEN.
 */
export default function InviteLink() {
  const { codigo } = useLocalSearchParams<{ codigo: string }>();
  const signedIn = useSession((s) => s.status === 'signedIn');
  if (signedIn) return <Redirect href="/inicio" />;
  usePendingInvite.setState({ code: codigo });
  return <Redirect href="/registro" />;
}
