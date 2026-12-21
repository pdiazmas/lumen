import { router } from 'expo-router';
import { useEffect } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { useMessaging } from '@/messaging/state';
import type { CallState } from './manager';

const idle = createStore<CallState>(() => ({ call: null }));

/** Las llamadas de la cuenta abierta y la que está en curso, si la hay. */
export function useCall() {
  const calls = useMessaging((s) => s.calls);
  const call = useStore(calls?.store ?? idle, (s) => s.call);
  return { calls, call };
}

/** Al sonar una llamada se abre la pantalla de llamada entrante, esté donde esté. */
export function useIncomingCalls() {
  const { call } = useCall();
  const ringing = call?.phase === 'ringing' ? call.id : null;
  useEffect(() => {
    if (ringing) router.push('/llamada/entrante');
  }, [ringing]);
}
