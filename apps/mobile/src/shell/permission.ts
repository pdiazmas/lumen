import { Linking } from 'react-native';

interface Permission {
  granted: boolean;
  canAskAgain: boolean;
}

/**
 * Pide un permiso del teléfono. Si ya se negó y el sistema no deja volver a preguntar, abre los
 * ajustes de la app, que es el único sitio donde se puede cambiar.
 */
export async function askPermission(
  request: () => Promise<Permission>,
  current?: Permission | null,
): Promise<boolean> {
  if (current && !current.granted && !current.canAskAgain) {
    await Linking.openSettings();
    return false;
  }
  const asked = await request();
  // Negado de antes: la petición vuelve al momento sin mostrar nada.
  if (!asked.granted && !asked.canAskAgain && !current) await Linking.openSettings();
  return asked.granted;
}
