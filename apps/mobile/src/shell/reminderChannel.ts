import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { i18n } from './i18n';

const CHANNELS = {
  volver: Notifications.AndroidImportance.DEFAULT,
  pedidos: Notifications.AndroidImportance.HIGH,
  /** Los que manda el servidor con la app cerrada (`google.ts`, en el servidor). */
  avisos: Notifications.AndroidImportance.HIGH,
};

/**
 * En Android cada tipo de recordatorio va en su canal, para poder apagar en los ajustes del móvil
 * los de volver a LUMEN sin perder los que se han pedido (un evento, una cita). El nombre se ve en
 * esos ajustes: no dice de qué apartado son (SEC-05). Crearlo otra vez solo le cambia el idioma.
 */
export async function reminderChannel(id: keyof typeof CHANNELS): Promise<string> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(id, {
      name: i18n.t(`center.channels.${id}`),
      importance: CHANNELS[id],
    });
  }
  return id;
}
