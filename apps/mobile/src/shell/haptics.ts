import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

/** En web no hay vibración, y que falle en un móvil no debe romper nada. */
const run = (vibrate: () => Promise<void>) => {
  if (Platform.OS !== 'web') void vibrate().catch(() => undefined);
};

/** Respuesta al tacto, corta y discreta: cambiar de pestaña, dar «me gusta» y pagar. */
export const haptic = {
  select: () => run(Haptics.selectionAsync),
  tap: () => run(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  success: () => run(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
};
