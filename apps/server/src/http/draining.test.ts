import { once } from 'node:events';
import { createServer, get, type ServerResponse } from 'node:http';
import { connect, type AddressInfo } from 'node:net';
import { followRequests } from './draining';

test('al parar se corta lo que está a medio pedir y se acaba lo ya pedido (REP-03)', async () => {
  const waiting: ServerResponse[] = [];
  const server = createServer((req, res) => {
    req.resume();
    waiting.push(res);
  });
  const cut = followRequests(server);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address() as AddressInfo;
  const silent = connect(port, '127.0.0.1');
  const slow = connect(port, '127.0.0.1');
  slow.write('POST / HTTP/1.1\r\nHost: a\r\nContent-Length: 100\r\n\r\n{');
  const answered = once(get({ port, host: '127.0.0.1', path: '/' }), 'response');
  while (waiting.length < 2) await new Promise((resolve) => setTimeout(resolve, 5));
  const gone = [silent, slow].map((socket) => {
    socket.on('error', () => undefined);
    return once(socket.resume(), 'close');
  });
  const closed = once(server.close(), 'close');
  cut();
  await Promise.all(gone);
  for (const res of waiting) res.end('hecho');
  const [response] = await answered;
  expect(response.statusCode).toBe(200);
  response.resume();
  await closed;
});
