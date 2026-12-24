import { useEffect, useRef } from 'react';
import { Animated, Easing } from 'react-native';

/**
 * El reloj de una historia: llena su barra y avisa al acabar. Pausar guarda lo que llevaba; pasar a
 * otra historia empieza de cero. Devuelve lo lleno que está, de 0 a 1.
 */
export function useStoryClock(
  storyId: string | undefined,
  running: boolean,
  durationMs: number,
  onEnd: () => void,
) {
  const fill = useRef(new Animated.Value(0)).current;
  const elapsed = useRef(0);
  const end = useRef(onEnd);
  end.current = onEnd;
  useEffect(() => {
    elapsed.current = 0;
    fill.setValue(0);
  }, [storyId, fill]);
  useEffect(() => {
    if (!running) return undefined;
    const started = Date.now();
    const left = Math.max(0, durationMs - elapsed.current);
    const bar = Animated.timing(fill, {
      toValue: 1,
      duration: left,
      easing: Easing.linear,
      useNativeDriver: false,
    });
    bar.start();
    const timer = setTimeout(() => end.current(), left);
    return () => {
      elapsed.current += Date.now() - started;
      bar.stop();
      clearTimeout(timer);
    };
  }, [storyId, running, durationMs, fill]);
  return fill;
}
