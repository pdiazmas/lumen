import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { Vibration } from 'react-native';
import { usePreferences } from '@/state/preferences';

// Los sonidos se cargan como recurso del paquete.
const TONE: number = require('../../assets/sounds/ring.wav');
/** Espera, vibra, pausa: se repite hasta que se contesta o deja de sonar. */
const PATTERN = [0, 800, 1200];

/** Tono y vibración de una llamada entrante. Devuelve cómo pararlos. */
export function ring(): () => void {
  let player: AudioPlayer | null = null;
  Vibration.vibrate(PATTERN, true);
  if (usePreferences.getState().sounds) {
    try {
      player = createAudioPlayer(TONE);
      player.loop = true;
      player.play();
    } catch {
      // Sin audio disponible, la llamada se ve y vibra igual.
    }
  }
  return () => {
    Vibration.cancel();
    player?.remove();
  };
}
