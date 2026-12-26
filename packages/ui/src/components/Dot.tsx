import { View, type ViewStyle } from 'react-native';
import { useTheme } from '../theme';
import { radius } from '../tokens';

/** Punto de «hay algo nuevo» sobre un icono. Quien no lo ve lo oye en la etiqueta de lo que marca. */
export function Dot({ style, testID }: { style: ViewStyle; testID?: string }) {
  const { colors, skin } = useTheme();
  return (
    <View
      testID={testID}
      pointerEvents="none"
      style={[
        {
          position: 'absolute',
          width: 8,
          height: 8,
          borderRadius: radius.full,
          backgroundColor: skin?.accent ?? colors.ink,
        },
        style,
      ]}
    />
  );
}
