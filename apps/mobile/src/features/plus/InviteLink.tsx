import { Redirect, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { useSession } from '@/state/session';
import { acceptPendingInvite, usePendingInvite } from './pendingInvite';

/** Enlace de invitación /i/<usuario>: guarda el código y lleva al registro o a Inicio. */
export default function InviteLink() {
  const { codigo } = useLocalSearchParams<{ codigo: string }>();
  const signedIn = useSession((s) => s.status === 'signedIn');
  usePendingInvite.setState({ code: codigo });
  useEffect(() => {
    if (signedIn) void acceptPendingInvite();
  }, [signedIn]);
  return <Redirect href={signedIn ? '/inicio' : '/registro'} />;
}
