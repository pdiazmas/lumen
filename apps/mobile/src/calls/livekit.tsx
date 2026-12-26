import {
  AndroidAudioTypePresets,
  AudioSession,
  registerGlobals,
  RNE2EEManager,
  RNKeyProvider,
  setupIOSAudioManagement,
  VideoView,
} from '@livekit/react-native';
import { ConnectionState, Room, RoomEvent, Track, type VideoTrack } from 'livekit-client';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { KeepAwake } from '@/shell/KeepAwake';
import {
  LOCAL_PARTICIPANT,
  type CallEngine,
  type CallSession,
  type ParticipantVideoProps,
} from './engine';

/** Sala abierta y un contador que sube con cada cambio de pistas: el vídeo se vuelve a pintar. */
const useRoom = create<{ room: Room | null; version: number }>(() => ({ room: null, version: 0 }));
const bump = () => useRoom.setState((s) => ({ version: s.version + 1 }));

const TRACK_EVENTS = [
  RoomEvent.TrackSubscribed,
  RoomEvent.TrackUnsubscribed,
  RoomEvent.TrackMuted,
  RoomEvent.TrackUnmuted,
  RoomEvent.LocalTrackPublished,
  RoomEvent.LocalTrackUnpublished,
] as const;

let globalsReady = false;

function cameraTrack(room: Room, participantId: string): VideoTrack | undefined {
  const participant =
    participantId === LOCAL_PARTICIPANT
      ? room.localParticipant
      : room.getParticipantByIdentity(participantId);
  const track = participant?.getTrackPublication(Track.Source.Camera)?.videoTrack;
  return track && !track.isMuted ? track : undefined;
}

/**
 * Por dónde se oye la llamada: de voz, por el auricular; con vídeo, por el altavoz. Unos auriculares
 * conectados van siempre primero. Devuelve cómo soltar el audio al acabar.
 */
async function routeAudio(video: boolean): Promise<() => Promise<void>> {
  if (Platform.OS === 'ios') {
    const release = setupIOSAudioManagement(video);
    return async () => release();
  }
  await AudioSession.configureAudio({
    android: {
      preferredOutputList: [
        'bluetooth',
        'headset',
        ...(video ? (['speaker', 'earpiece'] as const) : (['earpiece', 'speaker'] as const)),
      ],
      audioTypeOptions: AndroidAudioTypePresets.communication,
    },
  });
  await AudioSession.startAudioSession();
  return AudioSession.stopAudioSession;
}

/** El altavoz o lo que había antes de ponerlo: unos auriculares conectados o el auricular. */
async function speakerOutput(on: boolean): Promise<string> {
  if (Platform.OS === 'ios') return on ? 'force_speaker' : 'default';
  if (on) return 'speaker';
  const outputs = await AudioSession.getAudioOutputs();
  return ['bluetooth', 'headset'].find((o) => outputs.includes(o)) ?? 'earpiece';
}

function ParticipantVideo({ participantId, style }: ParticipantVideoProps) {
  const room = useRoom((s) => s.room);
  useRoom((s) => s.version);
  const track = room ? cameraTrack(room, participantId) : undefined;
  if (!track) return null;
  // Solo la cámara de delante se ve como en un espejo.
  const front = track.mediaStreamTrack.getSettings().facingMode !== 'environment';
  return (
    <>
      <KeepAwake />
      <VideoView
        videoTrack={track}
        style={style}
        mirror={participantId === LOCAL_PARTICIPANT && front}
        objectFit="cover"
      />
    </>
  );
}

/**
 * LiveKit con cifrado de extremo a extremo de los medios (MSG-17): cada móvil cifra cada fotograma
 * con la clave de la llamada, que solo viaja por el chat cifrado. El servidor reenvía sin poder ver.
 */
export const liveKitEngine: CallEngine = {
  ParticipantVideo,

  async connect({ url, token, video, key, wants, onParticipants, onReconnecting, onDisconnected }) {
    if (!globalsReady) {
      registerGlobals({ autoConfigureAudioSession: false });
      globalsReady = true;
    }
    const keyProvider = new RNKeyProvider({});
    if (key) await keyProvider.setSharedKey(key);
    const room = new Room({ encryption: { e2eeManager: new RNE2EEManager(keyProvider) } });
    const others = () => [...room.remoteParticipants.values()].map((p) => p.identity);
    // Al rehacer la conexión, la sala da por ida a la gente justo antes de decir que reconecta: se
    // espera a saberlo para no contar esas bajas, que harían volver a pedir paso a todos.
    const report = () =>
      queueMicrotask(() => {
        if (room.state === ConnectionState.Connected) onParticipants(others());
      });
    room
      .on(RoomEvent.ParticipantConnected, report)
      .on(RoomEvent.ParticipantDisconnected, report)
      .on(RoomEvent.Reconnecting, () => onReconnecting(true))
      .on(RoomEvent.Reconnected, () => {
        onReconnecting(false);
        report();
      })
      .on(RoomEvent.Disconnected, () => {
        useRoom.setState((s) => (s.room === room ? { room: null } : s));
        onDisconnected();
      });
    TRACK_EVENTS.forEach((event) => room.on(event, bump));
    let releaseAudio: () => Promise<void> = async () => undefined;
    const leave = async () => {
      useRoom.setState((s) => (s.room === room ? { room: null } : s));
      try {
        await room.disconnect();
      } finally {
        keyProvider.dispose();
        await releaseAudio();
      }
    };
    try {
      releaseAudio = await routeAudio(video);
      await room.connect(url, token);
      await room.setE2EEEnabled(true);
      const { microphone, camera } = wants();
      await room.localParticipant.setMicrophoneEnabled(microphone);
      // Sin permiso de cámara se habla igual: la pantalla la enseña apagada.
      if (camera) await room.localParticipant.setCameraEnabled(true).catch(() => undefined);
    } catch (error) {
      // Sin permiso o sin red no hay llamada: tampoco puede quedar la sala abierta por detrás.
      await leave().catch(() => undefined);
      throw error;
    }
    useRoom.setState({ room });
    onParticipants(others());

    const session: CallSession = {
      setMicrophone: async (on) => void (await room.localParticipant.setMicrophoneEnabled(on)),
      setCamera: async (on) => void (await room.localParticipant.setCameraEnabled(on)),
      switchCamera: async () => {
        const track = room.localParticipant.getTrackPublication(Track.Source.Camera)?.videoTrack;
        const facing = track?.mediaStreamTrack.getSettings().facingMode;
        await track?.restartTrack({ facingMode: facing === 'user' ? 'environment' : 'user' });
        bump();
      },
      setSpeaker: async (on) => AudioSession.selectAudioOutput(await speakerOutput(on)),
      setKey: (newKey) => keyProvider.setSharedKey(newKey),
      leave,
    };
    return session;
  },
};
