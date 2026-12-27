import type { ComponentType } from 'react';
import type { ViewStyle } from 'react-native';

/** Identidad del propio móvil en `ParticipantVideo`. */
export const LOCAL_PARTICIPANT = 'local';

export interface ConnectOptions {
  url: string;
  token: string;
  /** Con vídeo se oye por el altavoz; de voz, por el auricular. */
  video: boolean;
  /** Clave de los medios. Quien entra por un enlace la recibe después, al ser admitido. */
  key?: string;
  /** Lo que la persona tiene encendido ahora: se mira justo antes de abrir micrófono y cámara. */
  wants: () => { microphone: boolean; camera: boolean };
  /** Cuentas conectadas a la sala, sin contar la propia. */
  onParticipants: (accountIds: string[]) => void;
  /** Se ha cortado y se está volviendo a conectar, o ya se ha vuelto. */
  onReconnecting: (on: boolean) => void;
  onDisconnected: () => void;
}

export interface ParticipantVideoProps {
  participantId: string;
  style?: ViewStyle;
}

/** Una llamada en curso en el servidor de medios. */
export interface CallSession {
  setMicrophone(on: boolean): Promise<void>;
  setCamera(on: boolean): Promise<void>;
  switchCamera(): Promise<void>;
  setSpeaker(on: boolean): Promise<void>;
  setKey(key: string): Promise<void>;
  leave(): Promise<void>;
}

/** Audio y vídeo cifrados de extremo a extremo: LiveKit en el móvil, simulado en las pruebas. */
export interface CallEngine {
  connect(options: ConnectOptions): Promise<CallSession>;
  /** Vídeo de una cuenta o, con `LOCAL_PARTICIPANT`, el propio. */
  ParticipantVideo: ComponentType<ParticipantVideoProps>;
}
