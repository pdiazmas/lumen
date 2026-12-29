import { connectStream } from '@/messaging/stream';

class FakeSocket {
  static readonly OPEN = 1;
  static created: FakeSocket[] = [];
  readyState = 0;
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(readonly url: string) {
    FakeSocket.created.push(this);
  }
  send(data: string) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
}

describe('Canal de tiempo real del chat (MSG-01)', () => {
  const original = globalThis.WebSocket;
  beforeEach(() => {
    FakeSocket.created = [];
    globalThis.WebSocket = FakeSocket as unknown as typeof WebSocket;
  });
  afterEach(() => {
    globalThis.WebSocket = original;
  });

  test('el token va en el primer mensaje y cada aviso descarga los sobres', () => {
    const onEnvelopes = jest.fn();
    const stream = connectStream(() => 'token-1', onEnvelopes);
    const socket = FakeSocket.created[0]!;
    expect(socket.url).not.toContain('token-1');
    socket.onopen?.();
    expect(JSON.parse(socket.sent[0]!)).toEqual({ type: 'auth', accessToken: 'token-1' });
    socket.onmessage?.({ data: JSON.stringify({ type: 'envelopes' }) });
    socket.onmessage?.({ data: 'ruido' });
    expect(onEnvelopes).toHaveBeenCalledTimes(1);
    stream.close();
  });

  test('al volver a primer plano descarga y rehace la conexión solo si estaba caída', () => {
    const onEnvelopes = jest.fn();
    const stream = connectStream(() => 'token-1', onEnvelopes);
    const first = FakeSocket.created[0]!;
    first.readyState = FakeSocket.OPEN;
    stream.wake();
    expect(onEnvelopes).toHaveBeenCalledTimes(1);
    expect(FakeSocket.created).toHaveLength(1);

    first.readyState = 3;
    stream.wake();
    expect(onEnvelopes).toHaveBeenCalledTimes(2);
    expect(FakeSocket.created).toHaveLength(2);
    stream.close();
  });

  test('al dejar la app se cuelga ya, sin reintentar hasta volver (D-287)', () => {
    jest.useFakeTimers();
    const stream = connectStream(() => 'token-1', jest.fn());
    const first = FakeSocket.created[0]!;
    stream.sleep();
    expect(first.readyState).toBe(3);
    jest.advanceTimersByTime(60_000);
    expect(FakeSocket.created).toHaveLength(1);
    stream.wake();
    expect(FakeSocket.created).toHaveLength(2);
    stream.close();
    jest.useRealTimers();
  });

  test('una conexión que no saluda se rehace, y mientras tanto se descarga por HTTP (AUD-99)', () => {
    jest.useFakeTimers();
    const onEnvelopes = jest.fn();
    const stream = connectStream(() => 'token-1', onEnvelopes);
    // El servidor arrancando acepta la conexión pero no contesta.
    FakeSocket.created[0]!.onopen?.();
    jest.advanceTimersByTime(5_000);
    expect(onEnvelopes).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1_000);
    expect(onEnvelopes).toHaveBeenCalledTimes(1);
    expect(FakeSocket.created).toHaveLength(2);
    // La segunda saluda: descarga y ya no hay más reintentos.
    FakeSocket.created[1]!.onmessage?.({ data: JSON.stringify({ type: 'envelopes' }) });
    expect(onEnvelopes).toHaveBeenCalledTimes(2);
    jest.advanceTimersByTime(60_000);
    expect(FakeSocket.created).toHaveLength(2);
    // Si se corta después de saludar, se reconecta sin descarga de más.
    FakeSocket.created[1]!.close();
    jest.advanceTimersByTime(1_000);
    expect(FakeSocket.created).toHaveLength(3);
    expect(onEnvelopes).toHaveBeenCalledTimes(2);
    stream.close();
    jest.useRealTimers();
  });
});
