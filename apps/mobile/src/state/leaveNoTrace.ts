import { Image } from 'expo-image';
import { cancelEveryReminder, cancelMostReminders } from '@/shell/comeBack';
import { stopAwayNotices } from '@/shell/awayNotices';
import { onSignOut, useSession } from './session';

/**
 * Lo que queda en el móvil fuera de la memoria de la app y es de quien acaba de salir: los avisos
 * programados (recordatorios, eventos, la cita) y las fotos vistas. Un móvil sin sesión, quizá ya
 * de otra persona, no suena ni guarda nada suyo. Si la ha cerrado el servidor, la pregunta de una cita
 * en curso sigue: no dice de quién es, y quien está en ella la espera.
 */
onSignOut(() => {
  const { expelled } = useSession.getState();
  void (expelled ? cancelMostReminders() : cancelEveryReminder()).catch(() => undefined);
  stopAwayNotices();
  void Image.clearMemoryCache().catch(() => undefined);
  void Image.clearDiskCache().catch(() => undefined);
});
