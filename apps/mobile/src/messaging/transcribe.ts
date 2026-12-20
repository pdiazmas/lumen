import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';

/**
 * Transcribe una nota de voz en el propio móvil (MSG-04). Si el reconocimiento en el dispositivo
 * no está disponible devuelve null: el audio nunca se manda a un servicio externo.
 */
export async function transcribeOnDevice(uri: string, lang: string): Promise<string | null> {
  if (!ExpoSpeechRecognitionModule.supportsOnDeviceRecognition()) return null;
  const { granted } = await ExpoSpeechRecognitionModule.requestSpeechRecognizerPermissionsAsync();
  if (!granted) return null;

  return new Promise((resolve) => {
    let text = '';
    const subscriptions = [
      ExpoSpeechRecognitionModule.addListener('result', ({ isFinal, results }) => {
        if (isFinal) text = [text, results[0]?.transcript ?? ''].join(' ').trim();
      }),
      ExpoSpeechRecognitionModule.addListener('error', () => finish(null)),
      ExpoSpeechRecognitionModule.addListener('end', () => finish(text || null)),
    ];
    function finish(result: string | null) {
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
