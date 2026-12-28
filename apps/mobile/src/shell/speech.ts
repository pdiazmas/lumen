import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';

/** Una frase reconocida, con sus palabras y tiempos cuando el sistema los da. */
export interface Recognized {
  transcript: string;
  segments: { startTimeMillis: number; endTimeMillis: number; segment: string }[];
}

/**
 * Reconoce el habla de un archivo de audio o vídeo en el propio móvil (MSG-04, SOC-06). Si el
 * reconocimiento en el dispositivo no está disponible devuelve null: el audio nunca se manda a un
 * servicio externo.
 */
export async function recognizeOnDevice(uri: string, lang: string): Promise<Recognized[] | null> {
  if (!ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()) return null;
  const { granted } = await ExpoSpeechRecognitionModule.requestSpeechRecognizerPermissionsAsync();
  if (!granted) return null;

  return new Promise((resolve) => {
    const found: Recognized[] = [];
    const subscriptions = [
      ExpoSpeechRecognitionModule.addListener('result', ({ isFinal, results }) => {
        const best = results[0];
        if (isFinal && best) {
          found.push({ transcript: best.transcript, segments: best.segments ?? [] });
        }
      }),
      ExpoSpeechRecognitionModule.addListener('error', () => finish(null)),
      ExpoSpeechRecognitionModule.addListener('end', () => finish(found)),
    ];
    function finish(result: Recognized[] | null) {
      subscriptions.forEach((s) => s.remove());
      resolve(result);
    }
    ExpoSpeechRecognitionModule.start({
      lang,
      requiresOnDeviceRecognition: true,
      addsPunctuation: true,
      continuous: true,
      audioSource: { uri },
    });
  });
}
