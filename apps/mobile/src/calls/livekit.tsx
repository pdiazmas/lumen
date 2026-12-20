import { registerGlobals, RNE2EEManager, RNKeyProvider, VideoView } from '@livekit/react-native';
import { Room, RoomEvent, Track, type VideoTrack } from 'livekit-client';
import { create } from 'zustand';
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

function ParticipantVideo({ participantId, style }: ParticipantVideoProps) {
  const room = useRoom((s) => s.room);
  useRoom((s) => s.version);
  const track = room ? cameraTrack(room, participantId) : undefined;
  if (!track) return null;
  return (
    <VideoView
      videoTrack={track}
      style={style}
      mirror={participantId === LOCAL_PARTICIPANT}
      objectFit="cover"
    />
  );
}

/**
 * LiveKit con cifrado de extremo a extremo de los medios (MSG-17): cada móvil cifra cada fotograma
 * con la clave de la llamada, que solo viaja por el chat cifrado. El servidor reenvía sin poder ver.
 */
export const liveKitEngine: CallEngine = {
  ParticipantVideo,

  async connect({ url, token, key, video, onParticipants, onDisconnected }) {
    if (!globalsReady) {
      registerGlobals();
      globalsReady = true;
    }
    const keyProvider = new RNKeyProvider({});
    if (key) await keyProvider.setSharedKey(key);
    const room = new Room({ encryption: { e2eeManager: new RNE2EEManager(keyProvider) } });
    const others = () => [...room.remoteParticipants.values()].map((p) => p.identity);
    room
      .on(RoomEvent.ParticipantConnected, () => onParticipants(others()))
      .on(RoomEvent.ParticipantDisconnected, () => onParticipants(others()))
      .on(RoomEvent.Disconnected, () => {
        useRoom.setState({ room: null });
        onDisconnected();
      });
    TRACK_EVENTS.forEach((event) => room.on(event, bump));
    await room.connect(url, token);
    await room.setE2EEEnabled(true);
    await room.localParticipant.setMicrophoneEnabled(true);
    if (video) await room.localParticipant.setCameraEnabled(true);
    useRoom.setState({ room });
    onParticipants(others());

    const session: CallSession = {
      setMicrophone: async (on) => void (await room.localParticipant.setMicrophoneEnabled(on)),
      setCamera: async (on) => void (await room.localParticipant.setCameraEnabled(on)),
      switchCamera: async () => {
        const track = room.localParticipant.getTrackPublication(Track.Source.Camera)?.videoTrack;
        const facing = track?.mediaStreamTrack.getSettings().facingMode;
        await track?.restartTrack({ facingMode: facing === 'user' ? 'environment' : 'user' });
      },
      setKey: (newKey) => keyProvider.setSharedKey(newKey),
      leave: async () => {
        useRoom.setState({ room: null });
        await room.disconnect();
        keyProvider.dispose();
      },
    };
    return session;
  },
};
