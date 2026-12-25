const mockRoom = {
  log: [] as string[],
  h: {} as Record<string, () => void>,
  micDenied: false,
};
jest.mock('@livekit/react-native', () => ({
  registerGlobals: () => undefined,
  RNE2EEManager: class {},
  VideoView: () => null,
  RNKeyProvider: class {
    setSharedKey = async () => undefined;
    dispose = () => void mockRoom.log.push('dispose');
  },
}));
jest.mock('livekit-client', () => ({
  RoomEvent: new Proxy({}, { get: (_t, k) => String(k) }),
  Track: { Source: { Camera: 'camera' } },
  Room: class {
    remoteParticipants = new Map();
    on = (e: string, f: () => void) => {
      mockRoom.h[e] = f;
      return this;
    };
    connect = async () => void mockRoom.log.push('connect');
    setE2EEEnabled = async () => undefined;
    disconnect = async () => void mockRoom.log.push('disconnect');
    localParticipant = {
      setMicrophoneEnabled: async () => {
        mockRoom.log.push('mic');
        if (mockRoom.micDenied) throw new Error('NotAllowedError');
      },
      setCameraEnabled: async () => {
        throw new Error('NotAllowedError');
      },
    };
  },
}));
const { liveKitEngine } = jest.requireActual('@/calls/livekit');
const base = {
  url: 'u',
  token: 't',
  key: 'k',
  onParticipants: () => undefined,
  onDisconnected: () => undefined,
};
beforeEach(() => {
  mockRoom.log.length = 0;
});
test('micrófono denegado: se sale de la sala', async () => {
  mockRoom.micDenied = true;
  await expect(
    liveKitEngine.connect({ ...base, wants: () => ({ microphone: true, camera: false }) }),
  ).rejects.toThrow('NotAllowed');
  expect(mockRoom.log).toEqual(['connect', 'mic', 'disconnect', 'dispose']);
});
test('cámara denegada: tampoco queda la sala abierta', async () => {
  mockRoom.micDenied = false;
  await liveKitEngine
    .connect({ ...base, wants: () => ({ microphone: true, camera: true }) })
    .catch(() => undefined);
  expect(mockRoom.log).toContain('disconnect');
});
