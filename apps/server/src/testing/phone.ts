import { NodeSignalEngine } from '@lumen/crypto/signal';
import { MemoryDeviceStore, MessagingClient, type MessagingApi } from '@lumen/messaging/client';
import type { App } from 'supertest/types';
import request from 'supertest';

/**
 * El cliente de mensajería real de la app, con libsignal de Node, hablando HTTP con el servidor
 * como lo haría el móvil de una persona ya dada de alta (pruebas e2e).
 */
export async function messagingPhone(
  server: App,
  user: { accountId: string; auth: Record<string, string> },
) {
  const call = async (method: 'get' | 'put' | 'post', path: string, body?: object) => {
    const res = await request(server)[method](`/v1/messaging${path}`).set(user.auth).send(body);
    if (res.status >= 400) throw Object.assign(new Error(res.body.error.code), res.body.error);
    return res.body;
  };
  const api: MessagingApi = {
    register: (req) => call('put', '/device', req),
    uploadPreKeys: (req) => call('post', '/prekeys', req),
    preKeyCount: () => call('get', '/prekeys'),
    bundles: (id) => call('get', `/keys/${id}`),
    send: (req) => call('post', '/messages', req),
    inbox: () => call('get', '/messages'),
    ack: (ids) => call('post', '/messages/ack', { ids }),
  };
  const client = new MessagingClient(
    user.accountId,
    await NodeSignalEngine.create(),
    api,
    new MemoryDeviceStore(),
  );
  await client.start();
  return client;
}
