import { StatusText, radius, space, useTheme } from '@lumen/ui';
import { useIsFocused } from 'expo-router';
import { useEffect } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { create } from 'zustand';
import { useAction } from '@/api/useAction';

const SHOWN_MS = 4_000;

const useNote = create<{ text: string | null }>(() => ({ text: null }));

/**
 * Como `useAction`, para lo que se toca donde no cabe un texto de error (seguir en una lista,
 * aceptar una solicitud): si falla, lo dice un aviso al pie de la pantalla.
 */
export function useNotedAction<A extends unknown[]>(run: (...args: A) => Promise<unknown>) {
  const action = useAction(run);
  const { error } = action;
  useEffect(() => {
    if (error) useNote.setState({ text: error });
  }, [error]);
  return action;
}

/** El aviso al pie, en la pantalla que se está viendo; se va solo. */
export function FailureNote() {
  const text = useNote((s) => s.text);
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  useEffect(() => {
    if (!text) return undefined;
    const timer = setTimeout(() => useNote.setState({ text: null }), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [text]);
  if (!text || !focused) return null;
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: space[4],
        right: space[4],
        bottom: insets.bottom + space[4],
        padding: space[4],
        borderRadius: radius.md,
        backgroundColor: colors.ink,
      }}
    >
      <StatusText
        message={text}
        tone="inkInverse"
        align="center"
        accessibilityLiveRegion="assertive"
      />
    </View>
  );
}
