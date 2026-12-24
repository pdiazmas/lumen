import { Image } from 'expo-image';
import { cancelEveryReminder } from '@/shell/comeBack';
import { onSignOut } from './session';

/**
 * Lo que queda en el móvil fuera de la memoria de la app y es de quien acaba de salir: los avisos
 * programados (recordatorios, eventos, la cita) y las fotos vistas. Un móvil sin sesión, quizá ya
 * de otra persona, no suena ni guarda nada suyo.
 */
onSignOut(() => {
  void cancelEveryReminder().catch(() => undefined);
  void Image.clearMemoryCache().catch(() => undefined);
  void Image.clearDiskCache().catch(() => undefined);
});
