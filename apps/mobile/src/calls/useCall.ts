import { router } from 'expo-router';
import { useEffect } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { useMessaging } from '@/messaging/state';
import type { CallState } from './manager';
import { ring } from './ring';

const idle = createStore<CallState>(() => ({ call: null, ending: null }));

/** Las llamadas de la cuenta abierta, la que está en curso y cómo acabó la última. */
export function useCall() {
  const calls = useMessaging((s) => s.calls);
  const { call, ending, last } = useStore(calls?.store ?? idle);
  return { calls, call, ending, last };
}

/** Al sonar una llamada se abre la pantalla de llamada entrante, esté donde esté, con tono y vibración. */
export function useIncomingCalls() {
  const { call } = useCall();
  const ringing = call?.phase === 'ringing' ? call.id : null;
  useEffect(() => {
    if (!ringing) return undefined;
    router.push('/llamada/entrante');
    return ring();
  }, [ringing]);
}
