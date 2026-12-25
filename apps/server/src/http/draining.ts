import type { IncomingMessage, Server } from 'node:http';
import type { Socket } from 'node:net';

/**
 * Sigue las conexiones de un servidor y devuelve cómo cortar las que no han pedido nada o no han
 * acabado de pedirlo. Al apagarse, el puerto ya está cerrado y Node espera a todas: una sola
 * conexión muda alargaba el corte de cada despliegue. Lo que ya se está atendiendo no se toca.
 */
export function followRequests(server: Server): () => void {
  const sockets = new Map<Socket, IncomingMessage | null>();
  server.on('connection', (socket) => {
    sockets.set(socket, null);
    socket.once('close', () => sockets.delete(socket));
  });
  server.prependListener('request', (req) => sockets.set(req.socket, req));
  return () => {
    for (const [socket, request] of sockets) if (!request?.complete) socket.destroy();
  };
}
