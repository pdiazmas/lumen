import type { ImagePickerAsset } from 'expo-image-picker';
import { Platform } from 'react-native';

const SECOND_MS = 1000;

/** Lo que dura un vídeo elegido, en milisegundos: en la web el selector lo da en segundos. */
export const videoMs = ({ duration }: Pick<ImagePickerAsset, 'duration'>) =>
  Math.round((duration ?? 0) * (Platform.OS === 'web' ? SECOND_MS : 1));
